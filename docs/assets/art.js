/* Original vector art direction, built from type, arcs and simple solids. */
export function artwork(scene = 0, uid = "art") {
  const i = Number(scene) % 3,
    u = uid.replace(/[^a-zA-Z0-9]/g, ""),
    ref = (k) => "url(#" + u + k + ")";
  const colors = [
    ["#d3b7ff", "#8d70d9", "#f0ddff"],
    ["#f8fe9a", "#cad75d", "#eeffbc"],
    ["#ffb198", "#e38a7e", "#ffead5"],
  ][i];
  const can = (x, y, angle, scale, dark = false) =>
    '<g transform="translate(' +
    x +
    " " +
    y +
    ") rotate(" +
    angle +
    ") scale(" +
    scale +
    ')">' +
    '<path d="M-101 -225 Q-109 -212 -112 -193 L-112 186 Q-110 212 -96 221 Q0 241 96 221 Q110 209 112 186 L112 -193 Q109 -215 100 -225Z" fill="' +
    ref(dark ? "black" : "lime") +
    '"/>' +
    '<path d="M-110 -166 Q0 -146 110 -166 M-111 151 Q0 172 111 151" fill="none" stroke="' +
    (dark ? "#babeef" : "#454f21") +
    '" stroke-width="1.5" opacity=".7"/>' +
    '<path d="M-98 216 Q0 238 98 216" stroke="' +
    ref("silver") +
    '" fill="none" stroke-width="9"/>' +
    '<ellipse cy="-225" rx="101" ry="24" fill="' +
    ref("silver") +
    '"/><ellipse cy="-226" rx="91" ry="18.5" fill="#a8aba5" stroke="#353832" stroke-width="3"/><ellipse cx="-3" cy="-227" rx="62" ry="11" fill="none" stroke="#787c78" stroke-width="1.5"/><ellipse cx="-8" cy="-227" rx="23" ry="8.5" fill="#414644"/><ellipse cx="11" cy="-224" rx="23" ry="7.5" fill="none" stroke="#e2e1d9" stroke-width="5"/>' +
    '<g fill="' +
    (dark ? "#dcff57" : "#202a12") +
    '" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif"><text y="-123" font-size="12" font-weight="bold" letter-spacing="3">FIELD FORMULA</text><text y="-99" font-family="monospace" font-size="12">CITRUS / SERIES 01</text>' +
    '<g transform="translate(0 -3) skewX(-7)"><text y="2" font-weight="900" font-size="66" letter-spacing="-6">ZEST!</text></g>' +
    '<g fill="none" stroke="' +
    (dark ? "#dcff57" : "#222a14") +
    '" stroke-width="4">' +
    Array.from(
      { length: 7 },
      (_, j) =>
        '<path d="M-86 ' +
        (39 + j * 6) +
        " C-46 " +
        (-14 + j * 7) +
        " -11 " +
        (97 + j * 7) +
        " 28 " +
        (37 + j * 5) +
        " S68 " +
        (24 + j * 6) +
        " 88 " +
        (24 + j * 6) +
        '"/>',
    ).join("") +
    '</g><text y="124" font-size="13" font-weight="bold" letter-spacing="2">SPARKLING YUZU</text><text y="189" font-family="monospace" font-size="12">330 mL  ·  01 / 03</text></g>' +
    '<path d="M-99 -183 Q-105 8 -98 182" stroke="white" opacity=".24" fill="none" stroke-width="4"/></g>';
  const defs =
    '<defs><linearGradient id="' +
    u +
    'bg" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="' +
    colors[2] +
    '"/><stop offset=".58" stop-color="' +
    colors[0] +
    '"/><stop offset="1" stop-color="' +
    colors[1] +
    '"/></linearGradient><linearGradient id="' +
    u +
    'lime"><stop stop-color="#859622"/><stop offset=".10" stop-color="#c0d63b"/><stop offset=".28" stop-color="#e9ff77"/><stop offset=".52" stop-color="#dcf34e"/><stop offset=".83" stop-color="#b4c92b"/><stop offset="1" stop-color="#77891a"/></linearGradient><linearGradient id="' +
    u +
    'black"><stop stop-color="#202033"/><stop offset=".22" stop-color="#4a455c"/><stop offset=".44" stop-color="#343444"/><stop offset=".87" stop-color="#252433"/><stop offset="1" stop-color="#191922"/></linearGradient><linearGradient id="' +
    u +
    'silver"><stop stop-color="#5d6568"/><stop offset=".18" stop-color="#c8c8c2"/><stop offset=".38" stop-color="#faf8e3"/><stop offset=".7" stop-color="#8a918e"/><stop offset=".93" stop-color="#dddcd4"/><stop offset="1" stop-color="#696d6b"/></linearGradient><radialGradient id="' +
    u +
    'shadow"><stop stop-color="#342144" stop-opacity=".34"/><stop offset="1" stop-color="#342144" stop-opacity="0"/></radialGradient></defs>';
  const orbit =
    '<g fill="none" stroke="#4f3e65" stroke-width="1.3" opacity=".35"><ellipse cx="516" cy="333" rx="441" ry="119" transform="rotate(-28 516 333)"/><ellipse cx="516" cy="333" rx="436" ry="131" transform="rotate(-28 516 333)"/><path d="M0 554H1000" stroke-dasharray="3 7"/></g>';
  const subjects = [
    can(665, 315, 18, 0.86, true) + can(427, 332, -17, 1.05),
    can(630, 369, 55, 1.58) + can(104, 458, -24, 0.58, true),
    can(355, 383, -21, 0.74, true) + can(578, 306, 12, 1.03),
  ][i];
  const plus = (x, y) =>
    '<path d="M' +
    (x - 8) +
    " " +
    y +
    'h16m-8 -8v16" stroke="#403b46" stroke-width="1.7"/>';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ZEST 青柚气泡水原创广告分镜 ' +
    (i + 1) +
    '" viewBox="0 0 1000 640" preserveAspectRatio="xMidYMid slice">' +
    defs +
    '<rect width="1000" height="640" fill="' +
    ref("bg") +
    '"/>' +
    orbit +
    '<ellipse cx="530" cy="560" rx="260" ry="43" fill="' +
    ref("shadow") +
    '"/>' +
    subjects +
    plus(44, 46) +
    plus(956, 46) +
    plus(44, 594) +
    plus(956, 594) +
    '<g fill="#30263b" font-family="monospace" font-size="14" letter-spacing="2"><text x="68" y="51">FF / COLOR STUDY</text><text x="930" y="51" text-anchor="end">FIG. 0' +
    (i + 1) +
    '</text><text x="68" y="600">ZEST™  ·  YUZU SODA</text><text x="930" y="600" text-anchor="end">FRAMEFIELD LAB</text></g></svg>'
  );
}
