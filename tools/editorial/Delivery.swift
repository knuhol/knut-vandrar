import Darwin
import Foundation
import LocalAuthentication
import Security

enum DeliveryError: Error {
  case message(String)
}

func require(_ condition: Bool, _ message: String) throws {
  if !condition { throw DeliveryError.message(message) }
}

enum Environment: String, Codable { case local, dev, prod }

struct Profile: Decodable {
  let environment: Environment
  let issuer: String
  let port: Int?

  static func load(_ name: String) throws -> Profile {
    try require(
      name.range(of: #"^[a-z0-9][a-z0-9-]{0,62}$"#, options: .regularExpression) != nil,
      "Choose an installed profile.")
    let directory = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent("Library/Application Support/Knut vandrar/Editorial")
    let path = directory.appendingPathComponent(name + ".json")
    let flags = try path.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
    try require(
      flags.isRegularFile == true && flags.isSymbolicLink != true, "Invalid profile file.")
    let profile = try JSONDecoder().decode(Profile.self, from: Data(contentsOf: path))
    try require(
      profile.issuer.range(of: #"^[a-f0-9]{64}$"#, options: .regularExpression) != nil,
      "Configure the issuer shown when the credential was created.")
    return profile
  }

  var origin: URL {
    get throws {
      switch environment {
      case .local:
        guard let port, (1...65535).contains(port) else {
          throw DeliveryError.message("Set the preview API port.")
        }
        return URL(string: "http://127.0.0.1:\(port)")!
      case .dev: return URL(string: "https://dev.vandrar.se")!
      case .prod: return URL(string: "https://knut.vandrar.se")!
      }
    }
  }
}

struct Keychain {
  let profile: String
  func query(_ purpose: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: profile,
      kSecAttrService as String: "se.vandrar.editorial." + purpose,
      kSecAttrSynchronizable as String: false,
    ]
  }
  func read(_ purpose: String) throws -> String {
    var query = query(purpose)
    let context = LAContext()
    context.interactionNotAllowed = true
    query[kSecUseAuthenticationContext as String] = context
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
      let data = item as? Data, let value = String(data: data, encoding: .utf8)
    else {
      throw DeliveryError.message(
        "The selected profile needs an owner-authorized local Keychain item.")
    }
    return value
  }
  func saveCookie(_ cookie: String) throws {
    let data = Data(cookie.utf8)
    let match = query("dev-cookie")
    let status = SecItemUpdate(
      match as CFDictionary, [kSecValueData as String: data] as CFDictionary)
    if status == errSecItemNotFound {
      var new = match
      new[kSecValueData as String] = data
      try require(
        SecItemAdd(new as CFDictionary, nil) == errSecSuccess, "Could not save the DEV gate cookie."
      )
    } else {
      try require(status == errSecSuccess, "Could not update the DEV gate cookie.")
    }
  }
}

final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

struct Operation: Decodable {
  let operation: String
  let hike: UUID?
  let item: UUID?
  let field: String?
  let query: String?
  let pageOffset: Int?
  let part: Int?
  let etag: String?
  let key: String?
  let input: String?
  let output: String?
  let removeCover: Bool?
  let removeFeatured: Bool?

  static func decode(_ data: Data) throws -> Operation {
    let allowed: Set<String> = [
      "operation", "hike", "item", "field", "query", "pageOffset", "part",
      "etag", "key", "input", "output", "removeCover", "removeFeatured",
    ]
    guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      Set(object.keys).isSubset(of: allowed)
    else {
      throw DeliveryError.message("Choose a documented operation and its supported fields.")
    }
    return try JSONDecoder().decode(Operation.self, from: data)
  }

  func committed(_ object: Any?, profile: Profile) -> Bool {
    guard let receipt = object as? [String: Any], let hike, let key,
      let requestID = receipt["request_id"] as? String, UUID(uuidString: requestID) != nil
    else { return false }
    return receipt["outcome"] as? String == "committed"
      && receipt["environment"] as? String == profile.environment.rawValue
      && receipt["issuer"] as? String == profile.issuer
      && receipt["operation_id"] as? String == key
      && receipt["hike_id"] as? String == hike.uuidString.lowercased()
  }

  var hikePath: String {
    get throws {
      guard let hike else { throw DeliveryError.message("Specify the hike UUID.") }
      return "/hikes/" + hike.uuidString.lowercased()
    }
  }
  var itemPath: String {
    get throws {
      guard let item else { throw DeliveryError.message("Specify the item UUID.") }
      return "/" + item.uuidString.lowercased()
    }
  }
  func allowedField(_ allowed: [String]) throws -> String {
    guard let field, allowed.contains(field) else {
      throw DeliveryError.message("Choose a supported field.")
    }
    return field
  }
  func route() throws -> (String, String) {
    switch operation {
    case "context": return ("GET", "/context")
    case "find-hikes": return ("GET", "/hikes")
    case "read-hike": return ("GET", try hikePath)
    case "read-metadata": return ("GET", try hikePath + "/context")
    case "read-track":
      guard let part, part >= 0 else { throw DeliveryError.message("Specify a listed track part.") }
      return (
        "GET",
        try hikePath + "/tracks/" + allowedField(["planned", "recorded", "mapshare"]) + "/"
          + String(part)
      )
    case "receipt":
      return ("GET", "/receipts/" + (try operationKey()))
    case "read-text", "write-text":
      return (
        operation == "read-text" ? "GET" : "PATCH",
        try hikePath + "/text/"
          + allowedField(["title", "tagline", "summary_markdown", "description_markdown"])
      )
    case "list-photos", "add-photo":
      return (operation == "list-photos" ? "GET" : "POST", try hikePath + "/photos")
    case "read-photo", "replace-photo", "delete-photo":
      let method = ["read-photo": "GET", "replace-photo": "PUT", "delete-photo": "DELETE"][
        operation]!
      return (method, try hikePath + "/photos" + itemPath)
    case "read-image":
      return (
        "GET",
        try hikePath + "/photos" + itemPath + "/images/"
          + allowedField(["thumbnail", "gallery-960", "gallery-1600", "fullscreen"])
      )
    case "read-photo-text", "write-photo-text":
      return (
        operation == "read-photo-text" ? "GET" : "PATCH",
        try hikePath + "/photos" + itemPath + "/" + allowedField(["alt", "caption"])
      )
    case "read-order", "write-order", "read-featured", "write-featured", "read-cover",
      "write-cover":
      let suffix = operation.split(separator: "-").last!
      let path = suffix == "cover" ? "/cover" : "/photos/" + suffix
      return (operation.hasPrefix("read-") ? "GET" : "PUT", try hikePath + path)
    case "list-achievements", "add-achievement":
      return (operation == "list-achievements" ? "GET" : "POST", try hikePath + "/achievements")
    case "read-achievement", "edit-achievement", "delete-achievement":
      let method = [
        "read-achievement": "GET", "edit-achievement": "PATCH", "delete-achievement": "DELETE",
      ][operation]!
      return (method, try hikePath + "/achievements" + itemPath)
    default: throw DeliveryError.message("Unknown editorial operation.")
    }
  }
  func operationKey() throws -> String {
    guard let key, key.range(of: #"^[0-9]{10}\.[0-9a-f]{32}$"#, options: .regularExpression) != nil
    else { throw DeliveryError.message("Supply the saved UTC timestamp and random operation key.") }
    return key
  }
  func request(origin: URL) throws -> URLRequest {
    let (method, path) = try route()
    var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false)!
    parts.path = "/api/editorial/v1" + path
    var items: [URLQueryItem] = []
    if let query {
      try require(operation == "find-hikes", "Search requires find-hikes.")
      items.append(URLQueryItem(name: "q", value: query))
    }
    if let pageOffset {
      try require(
        pageOffset >= 0 && (operation.hasPrefix("list-") || operation == "find-hikes"),
        "Invalid list offset.")
      items.append(URLQueryItem(name: "offset", value: String(pageOffset)))
    }
    if operation == "delete-photo" {
      items.append(URLQueryItem(name: "remove_cover", value: String(removeCover ?? false)))
      items.append(URLQueryItem(name: "remove_featured", value: String(removeFeatured ?? false)))
    }
    if !items.isEmpty { parts.queryItems = items }
    var result = URLRequest(url: parts.url!)
    result.httpMethod = method
    if method != "GET" {
      guard let etag, etag.range(of: #"^"[0-9a-f]{64}"$"#, options: .regularExpression) != nil
      else { throw DeliveryError.message("Supply the ETag from the item read.") }
      result.setValue(etag, forHTTPHeaderField: "If-Match")
      result.setValue(try operationKey(), forHTTPHeaderField: "Idempotency-Key")
      if method != "DELETE" {
        guard let input else { throw DeliveryError.message("Specify the approved input file.") }
        let image = operation == "add-photo" || operation == "replace-photo"
        let limit = image ? 25_000_000 : 2 * 1024 * 1024
        let url = URL(fileURLWithPath: input)
        let flags = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        try require(
          flags.isRegularFile == true && (flags.fileSize ?? Int.max) <= limit,
          "Input exceeds the regular file limit.")
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        let data = try handle.read(upToCount: limit + 1) ?? Data()
        try require(!data.isEmpty && data.count <= limit, "Invalid input size.")
        result.httpBody = data
        result.setValue(
          image ? "application/octet-stream" : "application/json",
          forHTTPHeaderField: "Content-Type")
      }
    }
    return result
  }
}

func jsonOutput(_ value: [String: Any]) throws {
  let data = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data([10]))
}

func exchange(_ request: URLRequest, session: URLSession) async throws -> (Data, HTTPURLResponse) {
  let (data, response) = try await session.data(for: request)
  guard let response = response as? HTTPURLResponse else {
    throw DeliveryError.message("No HTTP response. Reconcile the operation.")
  }
  return (data, response)
}

func devCookie(_ keys: Keychain, profile: Profile, session: URLSession) async throws -> String {
  if let cached = try? keys.read("dev-cookie") {
    let pieces = cached.split(separator: " ", maxSplits: 1)
    if pieces.count == 2, let until = Double(pieces[0]), until > Date().timeIntervalSince1970 {
      return String(pieces[1])
    }
  }
  let origin = try profile.origin
  var request = URLRequest(url: origin.appendingPathComponent("api/preview/login"))
  request.httpMethod = "POST"
  request.setValue(origin.absoluteString, forHTTPHeaderField: "Origin")
  request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
  var form = URLComponents()
  form.queryItems = [
    URLQueryItem(name: "password", value: try keys.read("dev-gate")),
    URLQueryItem(name: "next", value: "/"),
  ]
  request.httpBody = Data(
    (form.percentEncodedQuery ?? "").replacingOccurrences(of: "+", with: "%2B").utf8)
  let (_, response) = try await exchange(request, session: session)
  let fields = response.allHeaderFields as? [String: String] ?? [:]
  guard response.statusCode == 303,
    let cookie = HTTPCookie.cookies(withResponseHeaderFields: fields, for: origin)
      .first(where: {
        $0.name == "__Host-dev_access" && $0.isSecure && $0.domain == "dev.vandrar.se"
          && $0.path == "/"
      }),
    let expiry = cookie.expiresDate
  else {
    throw DeliveryError.message(
      "DEV routing gate denied access. Check the owner-provisioned gate item.")
  }
  let value = cookie.name + "=" + cookie.value
  let end = min(
    expiry.timeIntervalSince1970, Date().addingTimeInterval(8 * 3600).timeIntervalSince1970)
  try keys.saveCookie(String(end) + " " + value)
  return value
}

#if !EDITORIAL_CLIENT_TEST
  @main
#endif
enum Delivery {
  static func run() async throws {
    guard CommandLine.arguments.count == 2 else {
      throw DeliveryError.message(
        "Supply one owner-configured profile and a JSON operation on stdin.")
    }
    let name = CommandLine.arguments[1]
    let bytes = try FileHandle.standardInput.read(upToCount: 16385) ?? Data()
    try require(bytes.count <= 16384, "Operation descriptor is too large.")
    let op = try Operation.decode(bytes)
    let profile = try Profile.load(name)
    let origin = try profile.origin
    var request = try op.request(origin: origin)
    let binary = op.operation == "read-image" || op.operation == "read-track"
    try require(!binary || op.output != nil, "Specify a new local file for downloaded bytes.")
    let config = URLSessionConfiguration.ephemeral
    config.urlCache = nil
    config.httpShouldSetCookies = false
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.timeoutIntervalForRequest = 60
    let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let keys = Keychain(profile: name)
    let context = origin.appendingPathComponent("api/editorial/v1/identity")
    var probe = URLRequest(url: context)
    if profile.environment == .dev {
      let cookie = try await devCookie(keys, profile: profile, session: session)
      probe.setValue(cookie, forHTTPHeaderField: "Cookie")
      request.setValue(cookie, forHTTPHeaderField: "Cookie")
    }
    let (data, reply) = try await exchange(probe, session: session)
    guard reply.statusCode == 200,
      let info = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      info["issuer"] as? String == profile.issuer,
      info["environment"] as? String == profile.environment.rawValue
    else {
      throw DeliveryError.message("Credential or deployment identity rejected before delivery.")
    }
    let token = try keys.read("bearer")
    try require(
      token.range(of: #"^kve1\.[a-f0-9]{32}\.[a-zA-Z0-9_-]{43}$"#, options: .regularExpression)
        != nil,
      "The stored editorial credential is malformed.")
    request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    let result: Data
    let response: HTTPURLResponse
    do {
      (result, response) = try await exchange(request, session: session)
    } catch {
      try jsonOutput([
        "environment": profile.environment.rawValue, "operation": op.operation,
        "hike": op.hike?.uuidString ?? "", "operation_id": op.key ?? "",
        "outcome": "uncertain pending verification",
        "error": "Check the exact receipt and read back the item.",
      ])
      exit(1)
    }
    var report: [String: Any] = [
      "environment": profile.environment.rawValue, "operation": op.operation,
      "status": response.statusCode,
    ]
    report["hike"] = op.hike?.uuidString
    report["operation_id"] = op.key
    var parsed: Any?
    if response.mimeType == "application/json" {
      parsed = try? JSONSerialization.jsonObject(with: result)
    }
    if request.httpMethod != "GET" {
      switch response.statusCode {
      case 200..<300 where op.committed(parsed, profile: profile): report["outcome"] = "committed"
      case 400..<500
      where response.statusCode != 408
        && response.value(forHTTPHeaderField: "X-Request-ID").flatMap(UUID.init(uuidString:)) != nil:
        report["outcome"] = "failed"
      default: report["outcome"] = "uncertain pending verification"
      }
    }
    report["request_id"] = response.value(forHTTPHeaderField: "X-Request-ID")
    report["etag"] = response.value(forHTTPHeaderField: "ETag")
    if binary, (200..<300).contains(response.statusCode), let output = op.output {
      let allowed =
        op.operation == "read-image"
        ? ["image/webp"] : ["application/gpx+xml", "application/vnd.google-earth.kml+xml"]
      guard allowed.contains(response.mimeType ?? "") else {
        try jsonOutput([
          "operation": op.operation, "outcome": "failed", "error": "Unexpected download format.",
        ])
        exit(1)
      }
      do {
        try result.write(to: URL(fileURLWithPath: output), options: .withoutOverwriting)
      } catch {
        try jsonOutput([
          "operation": op.operation, "outcome": "failed",
          "error": "Choose a new private output file.",
        ])
        exit(1)
      }
      report["output"] = output
    } else {
      report["result"] = parsed
      if request.httpMethod == "GET", (200..<300).contains(response.statusCode), parsed == nil {
        try jsonOutput([
          "operation": op.operation, "outcome": "failed",
          "error": "Expected a JSON response from the editorial API.",
        ])
        exit(1)
      }
    }
    try jsonOutput(report)
    if !(200..<300).contains(response.statusCode)
      || report["outcome"] as? String == "uncertain pending verification"
    {
      exit(1)
    }
  }
  static func main() async {
    umask(S_IRWXG | S_IRWXO)
    do { try await run() } catch DeliveryError.message(let message) {
      try? jsonOutput(["error": message, "outcome": "not attempted"])
      exit(1)
    } catch {
      try? jsonOutput([
        "outcome": "not attempted",
        "error": "Check the operation file, profile and deployment connectivity.",
      ])
      exit(1)
    }
  }
}
