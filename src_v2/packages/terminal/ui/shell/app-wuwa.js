/**
 * @file app-wuwa.js
 * @description 手机「鸣潮」图标。共用飞讯的浅底、深色线条和细亮边，在深浅壁纸上都能看清。
 */
// 光从左上方照射。轮廓、亮边和正面分开绘制，渐变定义在常驻的 panel.html 中。
const face = 'url(#fx-ww-face) #e8effb';
const rim = 'url(#fx-ww-edge) #f4f8ff';
const steel = 'url(#fx-ww-steel) #98abc7';
const ink = 'url(#fx-ww-ink) #263348';

// 和飞讯原图一样，外沿用银边包住两道细线。把主体略微内收，给外沿留出空间。
function emblem(outline, detail) {
  return `<g transform="translate(2 2) scale(.96)">
    <path d="${outline}" stroke="${rim}" stroke-width="13.6"/>
    <path d="${outline}" stroke-width="10.8"/>
    <path d="${outline}" stroke="${rim}" stroke-width="7"/>
    <path d="${outline}" fill="${face}"/>${detail}</g>`;
}

function shade(d, fill = steel) {
  return `<path d="${d}" stroke="none" fill="${fill}"/>`;
}

function line(d, width = 2.6, stroke = 'currentColor') {
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
}

function ring(x, y, r, fill, width = 0) {
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke-width="${width}"/>`;
}

export const wuwa = {
  label: '鸣潮',
  size: 100,
  samples: ['feixun', 'bounty', 'wallet'],
  glyphs: {
    // 快门、话题气泡和唱盘。
    moments: emblem('M50 8A42 42 0 1 1 50 92A42 42 0 1 1 50 8Z',
      ring(50, 50, 35.5, face, 2.5) +
      Array.from({ length: 6 }, (_, i) => `<g transform="rotate(${60 * i} 50 50)">` +
        shade('M33 17Q46 26 55 41L43 42Q40 29 33 17Z') +
        line('M33 19Q46 26 56 41') + '</g>').join('') +
      ring(50, 50, 13.5, ink) + shade('M50 40 53 47 60 50 53 53 50 60 47 53 40 50 47 47Z', '#fff')),
    forum: emblem('M50 12C27 12 8 26 8 47Q8 64 25 75L19 91 44 82C72 85 92 69 92 47C92 27 73 12 50 12Z',
      shade('M23 86 36 73Q72 77 90 43Q91 80 44 81Z') +
      line('M19 42Q22 28 40 22', 2.8, '#fff') +
      line('M45 28 36 65M64 28 55 65M31 39H70M28 54H67', 4.3) +
      ring(67, 54, 4, face, 2.5)),
    radio: emblem('M9 70H13Q16 76 26 79V69A34 34 0 0 1 26 27V9H86Q91 9 91 14V66Q91 85 72 85H9Z',
      shade('M10 81H73Q86 81 90 67Q90 84 73 84H10Z') +
      line('M33 14H38M86 15V18') +
      ring(54, 48, 33.5, ink, 2.5) + ring(54, 48, 29.5, rim) + ring(54, 48, 27, ink) +
      line('M37 31 44 38M64 38 71 31M37 65 44 58M64 58 71 65', 3.2, steel) +
      ring(54, 48, 12, face, 3.2) + ring(54, 48, 5.8, ink)) +
      line('M10 11V60', 6.6, ink) + line('M10 11V60', 3.8, rim) +
      ring(10, 21, 6.5, rim, 2.3) + ring(10, 21, 3.4, ink) +
      line('M9 94H91', 2.7, steel),
    // 委托单、开口齿轮与指针、贝币搭扣。
    bounty: emblem('M13 22 27 8H71Q77 8 77 14V17H82Q87 17 87 22V87Q87 92 82 92H23V82H13Z',
      shade('M24 82H64L77 69V18H82Q86 18 86 22V86Q86 91 81 91H24Z') +
      line('M22 82H64L77 69V16', 2.7) +
      shade('M63 82V69H77Z', ink) +
      line('M18 23 29 12H44', 2.7, '#fff') +
      shade('M27 33Q36 34 42 43L71 13 74 17 41 54Q36 42 25 39Z', ink) +
      line('M25 65Q27 59 34 59M25 74Q27 68 34 68M39 63H64M39 72H59', 3.4)),
    oracle: emblem(
      'M70 19 73 15Q76 11 81 14L86 18Q90 21 87 26L81 33Q78 36 74 33C62 23 42 25 34 43L55 43Q59 43 62 45L68 48Q71 50 68 52L62 55Q59 57 55 57H34C42 75 62 77 74 67Q78 64 81 67' +
      'L87 74Q90 79 86 82L81 86Q76 89 73 85L70 81Q66 83 61 84L60 88Q59 92 55 92H48Q44 92 43 88L42 83Q37 81 33 78L28 81Q24 84 21 80L17 75Q14 71 17 68L20 64Q18 61 17 58' +
      'L12 57Q8 56 8 52V48Q8 44 12 43L17 42Q18 39 20 36L17 32Q14 29 17 25L21 20Q24 16 28 19L33 22Q37 19 42 17L43 12Q44 8 48 8H55Q59 8 60 12L61 16Q66 17 70 19Z',
      shade('M11 51Q18 56 35 54Q53 56 67 50L60 54Q58 56 54 56H32C40 75 64 83 81 69L86 76Q88 79 85 81L80 85Q76 87 71 79Q65 82 60 83L59 87Q58 91 54 91H49Q45 91 44 87L43 82Q37 80 33 76L28 80Q24 82 22 79L18 74Q16 71 19 68L22 64L18 57Q12 57 11 51Z') +
      line('M28 50H54', 3.2) +
      ring(25, 50, 7, ink, 2.3) + ring(23.2, 48, 2.3, '#fff') +
      line('M23 36Q32 21 49 20', 3.7, '#fff') + ring(55, 20, 1.9, '#fff')),
    wallet: emblem('M9 31Q9 23 18 21L65 10Q71 9 72 16L73 23H79Q88 23 88 34V44Q94 44 94 52V69Q94 75 88 75Q88 87 78 87H19Q9 87 9 77Z',
      shade('M12 29 69 16 71 23 26 34 17 34Z') +
      line('M10 29Q10 35 20 35H86M26 34 73 23') +
      shade('M11 70Q13 78 25 78H84Q83 86 76 86H19Q11 86 11 77Z') +
      shade('M92 52Q92 45 86 45H66A14 14 0 0 0 66 73H88Q92 73 92 69Z') +
      line('M89 44H66A15 15 0 0 0 66 74H88') +
      ring(67, 59, 11.2, face, 2.4) +
      line('M73 50C80 61 64 68 63 60C62 55 68 54 68 59', 2.4) +
      line('M16 58Q31 58 35 74M16 66Q23 66 26 74', 2.5) + ring(29, 63, 3.1, ink)),
    // 相机镜头里的风景、个人头像、调节滑杆。
    cg: emblem('M9 37Q9 25 21 25H30L37 14H63L70 25H79Q91 25 91 37V72Q91 84 79 84H21Q9 84 9 72Z',
      shade('M11 55H89V73Q89 82 78 82H21Q11 82 11 73Z') +
      line('M10 55H90M43 22H57') +
      ring(50, 54, 24, rim, 2.7) + ring(50, 54, 18.5, steel, 2.4) +
      shade('M33 60 44 47 54 59 60 54 67 61A18 18 0 0 1 33 60Z', ink) +
      ring(57, 46, 4.1, '#fff') + ring(80, 36, 4, ink) + line('M18 35H25', 3.3)),
    me: emblem('M50 8A42 42 0 1 1 50 92A42 42 0 1 1 50 8Z',
      shade('M18 75Q24 53 46 53Q69 53 77 80Q49 101 18 75Z') +
      shade('M22 77Q28 60 46 60Q65 60 72 81Q48 99 22 77Z', ink) +
      line('M18 76Q23 53 46 53Q68 53 77 81', 2.5) + ring(46, 34, 14, face, 2.6) +
      ring(46, 34, 9.5, ink) + line('M55 15Q81 21 84 48', 2.4) +
      ring(76, 30, 4, face, 2.4) + shade('M73 41 76 49 84 52 76 55 73 63 70 55 62 52 70 49Z', ink)),
    settings: emblem('M44 9Q50 6 56 9L83 24Q88 27 88 34V66Q88 73 83 76L56 91Q50 94 44 91L17 76Q12 73 12 66V34Q12 27 17 24Z',
      shade('M14 53Q31 80 51 82Q67 77 86 55V67Q86 71 81 75L54 90Q50 92 46 90L18 75Q14 72 14 67Z') +
      line('M26 32H74M26 50H74M26 68H74', 3.1) +
      ring(41, 32, 7.4, face, 2.6) + ring(61, 50, 7.4, face, 2.6) + ring(44, 68, 7.4, face, 2.6) +
      ring(41, 32, 3.5, ink) + ring(61, 50, 3.5, ink) + ring(44, 68, 3.5, ink)),
    // 前层保留飞讯三点连线，后层气泡用银蓝底和弧形高光。
    feixun: emblem('M8 28Q8 10 26 10H60Q78 10 78 28V30Q92 32 92 46V66Q92 76 82 78V91L62 78H47Q34 78 32 68L16 80V64Q8 61 8 51Z',
      shade('M32 66H57Q78 66 78 32Q91 34 91 46V66Q91 75 81 77V89L62 77H47Q35 77 32 66Z') +
      line('M31 68 38 63H60Q78 63 78 45V28M26 27 43 46 61 28', 2.9) +
      ring(26, 27, 4.8, face, 2.6) + ring(43, 46, 7, face, 2.7) + ring(43, 46, 3, ink) +
      ring(61, 28, 10, rim, 2.7) + ring(61, 28, 5.3, ink) +
      line('M83 48V62Q83 70 74 70H68', 2.6, '#fff')),
  },
};
