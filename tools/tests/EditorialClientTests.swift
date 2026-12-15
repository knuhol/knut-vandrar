import Foundation

@main
enum EditorialClientTests {
  static func main() throws {
    let hike = UUID()
    let operationID =
      "1797200000." + UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
    let profile = Profile(
      environment: .local, issuer: String(repeating: "d", count: 64), port: 56349)
    let input = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let bytes = Data(#"{"values":{"cs":"Vrchol"}}"#.utf8)
    try bytes.write(to: input, options: .withoutOverwriting)
    defer { try? FileManager.default.removeItem(at: input) }

    let tag = "\"" + String(repeating: "f", count: 64) + "\""
    var descriptor: [String: Any] = [
      "operation": "write-text", "hike": hike.uuidString,
      "field": "tagline", "etag": tag, "key": operationID, "input": input.path,
    ]
    func decode() throws -> Operation {
      try Operation.decode(JSONSerialization.data(withJSONObject: descriptor))
    }
    let op = try decode()
    let request = try op.request(origin: profile.origin)
    precondition(request.httpMethod == "PATCH" && request.httpBody == bytes)
    precondition(request.url?.host == "127.0.0.1" && request.url?.port == 56349)
    precondition(
      request.url?.path == "/api/editorial/v1/hikes/" + hike.uuidString.lowercased()
        + "/text/tagline")
    precondition(request.value(forHTTPHeaderField: "If-Match") == tag)
    precondition(request.value(forHTTPHeaderField: "Idempotency-Key") == operationID)
    precondition(request.value(forHTTPHeaderField: "Authorization") == nil)

    var receipt: [String: Any] = [
      "request_id": UUID().uuidString, "hike_id": hike.uuidString.lowercased(),
      "operation_id": operationID, "issuer": profile.issuer, "environment": "local",
      "outcome": "committed",
    ]
    precondition(op.committed(receipt, profile: profile))
    for field in ["hike_id", "request_id", "operation_id", "issuer", "environment", "outcome"] {
      let original = receipt.removeValue(forKey: field)
      precondition(!op.committed(receipt, profile: profile))
      receipt[field] = original
    }
    descriptor["url"] = "https://example.invalid"
    precondition((try? decode()) == nil)
    descriptor.removeValue(forKey: "url")
    for field in ["hike", "field", "etag", "key", "input"] {
      let original = descriptor.removeValue(forKey: field)
      let rejected = try? decode().request(origin: profile.origin)
      precondition(rejected == nil)
      descriptor[field] = original
    }
    descriptor["operation"] = "publish-hike"
    let rejected = try? decode().request(origin: profile.origin)
    precondition(rejected == nil)
  }
}
