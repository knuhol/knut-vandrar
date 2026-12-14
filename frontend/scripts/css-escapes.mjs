// CSS hex escapes consume up to six digits and one optional whitespace terminator.
export function decodeCssEscapes(text) {
  return text.replace(/\\(?:([0-9a-f]{1,6})\s?|(\r\n|[\n\r\f])|(.))/gi, (_, hex, newline, char) => {
    if (newline) {
      return ''
    }
    if (!hex) {
      return char
    }

    const point = Number.parseInt(hex, 16)
    if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) {
      return '\ufffd'
    }

    return String.fromCodePoint(point)
  })
}
