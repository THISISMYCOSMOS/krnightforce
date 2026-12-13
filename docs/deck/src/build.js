const pptxgen = require('pptxgenjs');
const path = require('path');
const A = f => path.join(__dirname, 'a', f);
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5
pres.title = 'Midnight Proof Kit';
pres.theme = { headFontFace: 'Pretendard', bodyFontFace: 'Pretendard' };

// Midnight brand hub: Black 0A0A0A, White FFFFFF, Blue 0000FE, font Outfit (latin)
const BLK = '0A0A0A', WH = 'FFFFFF', BLUE = '0000FE', TINT = '7B7BFF', RED = 'FF6B6B';
const OUT = 'Outfit', KR = 'Pretendard', MONO = 'Consolas';
// four sizes only
const S72 = 72, S40 = 40, S20 = 20, S14 = 14;
const L = 0.75, CW = 11.83;

for (const bg of ['bg-tr', 'bg-bl', 'bg-cover', 'bg-red']) {
  pres.defineSlideMaster({ title: bg, background: { path: A(bg + '.png') },
    objects: [
      { placeholder: { options: { name: 'kicker', type: 'body', x: L, y: 0.55, w: CW, h: 0.35, fontFace: 'Outfit SemiBold', fontSize: S14, color: bg === 'bg-red' ? RED : TINT, bold: false, charSpacing: 3, margin: 0, valign: 'middle', align: 'center' }, text: '' } },
      { placeholder: { options: { name: 'title', type: 'title', x: L, y: 0.95, w: CW, h: 0.85, fontFace: 'Pretendard SemiBold', fontSize: S40, color: WH, bold: false, margin: 0, valign: 'middle', align: 'center' }, text: '' } },
    ] });
}

function slide(bg, kicker, title, notes) {
  const s = pres.addSlide({ masterName: bg });
  if (kicker) s.addText(kicker, { placeholder: 'kicker' });
  if (title) s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}
// title runs: [['plain'], ['accent', true]]
const T = (parts, accent = TINT) => parts.map(([t, a]) => ({ text: t, options: a ? { color: accent } : {} }));
function wt(o, big) { // bold -> lighter static weights (v16)
  if (!o || !o.bold) return o;
  const f = o.fontFace || KR, sz = o.fontSize || S20;
  o = Object.assign({}, o, { bold: false });
  if (f === OUT) o.fontFace = 'Outfit SemiBold';
  else if (f === KR) o.fontFace = 'Pretendard SemiBold';
  return o;
}
function txt(s, text, o) {
  const base = Object.assign({ isTextBox: true, margin: 0, fontFace: KR, fontSize: S20, color: WH, valign: 'top' }, o);
  if (Array.isArray(text)) text = text.map(r => ({ text: r.text, options: r.options && r.options.bold ? wt(Object.assign({ fontFace: base.fontFace, fontSize: base.fontSize }, r.options)) : r.options }));
  s.addText(text, wt(base));
}
function logo(s) { s.addImage({ path: A('logo-white.png'), x: 11.38, y: 0.58, w: 1.2, h: 0.27 }); }
function card(s, x, y, w, h, opt = {}) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08,
    fill: opt.fill ? { color: opt.fill } : { color: WH, transparency: 94 },
    line: opt.fill ? { color: opt.fill, width: 0.75 } : { color: WH, transparency: 85, width: 0.75 } });
}
function num(s, n, x, y, color = TINT) { txt(s, n, { x, y, w: 1, h: 0.3, fontFace: OUT, fontSize: S14, bold: true, color }); }
function rule(s, x, y, w, hl) { s.addShape(pres.shapes.LINE, { x, y, w, h: 0, line: hl ? { color: BLUE, width: 2.25 } : { color: WH, transparency: 75, width: 0.75 } }); }
function chip(s, t, x, y, w, filled) {
  s.addShape(pres.shapes.RECTANGLE, { x, y, w, h: 0.55, fill: filled ? { color: BLUE } : { color: BLK, transparency: 100 }, line: { color: filled ? BLUE : WH, width: 1, dashType: filled ? 'solid' : 'solid' } });
  txt(s, t, { x, y, w, h: 0.55, align: 'center', valign: 'middle' });
}
function srow(s, y, label, text, extra, noRule, labelFont) {
  if (!noRule) rule(s, 2.97, y, 7.4, false);
  txt(s, label, { x: 2.97, y: y + 0.2, w: 7.4, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center', fontFace: labelFont || KR });
  txt(s, text, { x: 2.97, y: y + 0.52, w: 7.4, h: 0.45, align: 'center' });
  if (extra) txt(s, extra, { x: 2.97, y: y + 0.97, w: 7.4, h: 0.3, fontSize: S14, color: RED, align: 'center' });
}
function caption(s, t) { s.addNotes('\n\n[화면에서 옮긴 설명] ' + t.replace(/\n/g, ' · ')); } // v19: no small footnotes on slides

// 1 cover — Countersign cover: logo top-left, two-tone headline left, product visual right
{
  const s = pres.addSlide({ masterName: 'bg-cover' });
  txt(s, 'Midnight', { x: L, y: 2.0, w: 6.2, h: 1.1, fontFace: OUT, fontSize: S72, bold: true, valign: 'middle' });
  txt(s, 'Proof Kit', { x: L, y: 3.0, w: 6.2, h: 1.1, fontFace: OUT, fontSize: S72, bold: true, color: TINT, valign: 'middle' });
  txt(s, 'Midnight 앱의 프라이버시 설계와 실행 확인', { x: L, y: 4.35, w: 6.2, h: 0.45 });
  txt(s, 'Claude Code 플러그인', { x: L, y: 4.85, w: 6.2, h: 0.35, fontSize: S14, color: TINT, bold: true });
  txt(s, 'KR Nightforce 2기 활동 마무리 · 박성준', { x: L, y: 6.6, w: 6.2, h: 0.35, fontSize: S14 });
  s.addImage({ path: A('cover-chips1.png'), x: 6.75, y: 3.0, w: 5.85, h: 5.85 * 210 / 1100 });
  logo(s);
  s.addNotes('Midnight Proof Kit입니다. 기획에서 정한 프라이버시 명세를 지도로 보고, 실제 계약을 실행한 결과와 비교하는 Claude Code 플러그인입니다. 오른쪽은 실제 지도 화면의 일부입니다.');
}

// 2 background — three value positions
{
  const s = slide('bg-tr', 'BACKGROUND', '값의 공개 범위',
    '영지식 증명을 써도 무엇을 공개할지는 개발자가 정해야 합니다. Proof Kit는 값마다 세 위치 중 하나로 정리합니다. 비공개 값이 증명의 입력으로 쓰일 수도 있어서, 이 셋은 Midnight의 강제 구조가 아니라 Proof Kit의 분류입니다.');
  txt(s, '영지식 증명을 써도 무엇을 공개할지는 개발자가 정함', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const cs = [
    ['01', '내 기기에만', '체인: 안 보임', '예: 실제 거래 건수, 평점', false],
    ['02', '조건만 증명', '체인: 충족 여부만', '예: 거래 20건 이상, 평점 4.5 이상', true],
    ['03', '체인에 공개', '체인: 값 그대로', '예: 공개형 경매의 낙찰가', false]];
  const w = (CW - 0.8) / 3;
  cs.forEach(([n, a, b, c, hl], i) => {
    const x = L + i * (w + 0.4), y = 3.2;
    rule(s, x, y, w, hl);
    txt(s, a, { x, y: y + 0.35, w, h: 0.5, bold: true, color: hl ? TINT : WH, align: 'center' });
    txt(s, b, { x, y: y + 1.0, w, h: 0.5, align: 'center' });
    txt(s, c, { x, y: y + 1.9, w, h: 0.4, fontSize: S14, align: 'center' });
  });
}

// 3 drivacy
{
  const s = slide('bg-bl', 'LESSON · DRIVACY', 'drivacy에서 놓친 설계',
    '첫 Midnight 앱 drivacy입니다. 운전 기록은 비공개로 두고 보험사에는 운전 점수만 보내도록 기획했습니다. 코드보다 기획에서 정하지 않은 것이 문제였습니다. 지금은 세 가지 모두 Proof Kit가 기획 질문으로 묻습니다. 세 번째 질문(이 숨김으로 누가 이득을 보나요?)은 drivacy 경험에서 넣었습니다.');
  txt(s, '첫 Midnight 앱. 운전 기록은 비공개, 보험사에는 운전 점수만 전달하도록 기획', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const rows = [['보증 주체', '운전 기록의 진위를 누가 보증할지 정하지 않음', null],
    ['공개 범위', '가입자별 계약에서 운행 횟수와 시간대가 드러남', null],
    ['비공개의 이득', '이득이 가입자에게만 돌아감', null]];
  rows.forEach(([a, b, q], i) => srow(s, 3.0 + i * 1.2, a, b, q));
}

// 4 flow
{
  const s = slide('bg-tr', 'PROOF KIT', T([['기획 → 지도 → '], ['실행 확인', 1]]),
    '세 단계는 같은 프라이버시 명세를 씁니다. 대화로 명세를 쓰고, 스크립트가 명세를 읽어 지도를 그리고(지도가 없으면 /proof:map, 명세 저장 때 훅이 자동으로 다시 그리는 기능은 실제 세션 확인 전), 계약이 생기면 로컬에서 실행해 명세와 비교한 결과를 같은 지도에 표시합니다.');
  const cs = [['01', '기획 대화', '/proof:spec', '값별 공개 범위를 정해 프라이버시 명세에 기록'],
    ['02', '프라이버시 지도', 'privacy-map.html', '명세를 읽어 지도를 그림'],
    ['03', '실행 확인', null, '컴파일한 계약을 로컬에서 실행해 명세와 결과 비교']];
  const gap = 0.6, w = (CW - 2 * gap) / 3;
  cs.forEach(([n, a, code, b], i) => {
    const x = L + i * (w + gap), y = 2.9;
    rule(s, x, y, w, i === 2);
    txt(s, n, { x, y: y + 0.3, w, h: 0.3, fontFace: OUT, fontSize: S14, bold: true, color: TINT, align: 'center' });
    txt(s, a, { x, y: y + 0.75, w, h: 0.5, bold: true, color: i === 2 ? TINT : WH, align: 'center' });
    if (code) txt(s, code, { x, y: y + 1.3, w, h: 0.4, fontFace: MONO, fontSize: S14, align: 'center' });
    txt(s, b, { x: x + 0.1, y: y + 1.85, w: w - 0.2, h: 1.0, align: 'center' });
    if (i < 2) txt(s, '→', { x: x + w, y: y + 0.72, w: gap, h: 0.55, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  });
  caption(s, '프라이버시 명세 = 값마다 어디에 둘지와 그 이유를 적은 파일(privacy-spec.json) · 세 단계가 한 Claude Code 세션 안에서 이어짐', 6.3);
}

// 5 example
{
  const s = slide('bg-bl', 'EXAMPLE', '중고거래 판매자 배지',
    '거래 내역은 숨기고 조건 충족만 증명하는 판매자 배지입니다. 한 줄로 시작하면 Proof Kit가 앱을 한 문장으로 다시 말하고, 명세 초안을 저장하고, 질문을 하나 묻습니다.');
  txt(s, '첫 입력', { x: L, y: 2.2, w: CW, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
  txt(s, '/proof:spec 중고거래 앱에 판매자 신뢰 배지를 붙이고 싶어. 거래 내역은 안 보여 주고\n“거래 20건 이상, 평점 4.5 이상” 같은 것만 증명되게 하고 싶어.', { x: 1.17, y: 2.6, w: 11, h: 0.95, align: 'center', lineSpacingMultiple: 1.3 });
  [['증명할 조건', 1.42, ['거래 20건 이상', '평점 4.5 이상'], true], ['숨길 원본 값', 6.92, ['실제 거래 건수', '실제 평점'], false]].forEach(([lab, gx, cs, f]) => {
    txt(s, lab, { x: gx, y: 4.2, w: 5.0, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    chip(s, cs[0], gx, 4.65, 2.4, f); chip(s, cs[1], gx + 2.6, 4.65, 2.4, f);
  });
}

// 6 questions
{
  const s = slide('bg-tr', 'PLANNING', '프라이버시 설계 질문',
    '한 번에 한 항목씩 묻고 답을 명세에 반영합니다. 보증 주체와 공개 범위는 drivacy에서 정하지 않았던 두 가지입니다. 이미 정한 명세와 부딪히는 요청이 오면 계약을 바로 고치지 않고 지도에 충돌로 먼저 올립니다. 한 번에 하나씩 묻는 방식이 더 낫다는 근거는 아직 없습니다(12장).');
  txt(s, '한 번에 한 항목씩 묻고 답을 명세에 반영', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const rows = [['보증 주체', '거래 건수와 평점의 진위를 누가 보증하나요?'],
    ['공개 범위', '구매자와 체인에는 무엇이 보이나요?'],
    ['수명 주기', '휴대폰을 잃어버리면 기존 배지는 어떻게 되나요?'],
    ['숨김의 이득', '이 숨김으로 누가 이득을 보나요?']];
  rows.forEach(([d, q], i) => srow(s, 2.85 + i * 0.97, d, q));
}

// 7 demo
{
  const s = pres.addSlide({ masterName: 'bg-cover' });
  txt(s, 'DEMO', { x: L, y: 0.55, w: CW, h: 0.35, fontFace: OUT, fontSize: S14, bold: true, color: TINT, charSpacing: 3, valign: 'middle', align: 'center' });
  txt(s, '판매자 배지 데모', { x: L, y: 0.95, w: CW, h: 0.85, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
  txt(s, '녹화 영상 2분 · 영어 내레이션', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const lines = ['앱을 한 줄로 설명하면 명세와 지도 생성', '계약이 명세와 다르면 지도에 빨간 칸', '계약을 고치면 다시 검사해 약속과 다른 값 0개'];
  lines.forEach((t, i) => srow(s, 2.75 + i * 0.95, '0' + (i + 1), t, null, true, OUT));
  rule(s, 2.97, 5.75, 7.4, false);
  txt(s, '전체 영상', { x: L, y: 5.95, w: CW, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
  txt(s, [{ text: 'github.com/THISISMYCOSMOS/krnightforce · README 맨 위', options: { hyperlink: { url: 'https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/media/proofkit-demo.mp4' }, color: WH } }], { x: L, y: 6.3, w: CW, h: 0.45, align: 'center' });
  s.addNotes('녹화 영상 2분(영어 내레이션·자막). 판매자 배지 앱을 한 줄 설명에서 시작해, 계약이 명세와 다르게 거래 횟수를 공개하면 Stop 훅이 실행해 지도에 빨간 칸이 생기고, 계약을 고치면 다시 검사해 약속과 다른 값이 없어지는 흐름입니다. 영상: https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/media/proofkit-demo.mp4');
}

// 8 map before
{
  const s = slide('bg-tr', 'MAP · BEFORE', T([['위치 미정 '], ['5개', 1]]),
    '첫 응답 직후의 지도입니다(12/9 대화 화면, 현재 버전은 첫 응답에 추천 위치를 먼저 채움). 어디에 둘지 아직 정하지 않은 값 5개가 경계선 위 점선 칸에 있습니다. "위치 미정"은 지도 화면에 나오는 말 그대로입니다.');
  const w = 8.7, h = w * 896 / 2176;
  s.addImage({ path: A('map-before.png'), x: L, y: 2.1, w, h });
  txt(s, [{ text: '점선 칸', options: { bold: true, breakLine: true } }, { text: '어디에 둘지 아직 정하지 않은 값', options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
    { text: '파란 세로선', options: { bold: true, breakLine: true } }, { text: '왼쪽 내 기기·증명 내부', options: { breakLine: true } }, { text: '오른쪽 공개 체인 기록', options: {} }],
    { x: L + w + 0.35, y: 2.71, w: CW - w - 0.35, h: 3.5 });
}

// 9 map after
{
  const s = slide('bg-tr', 'MAP · AFTER', T([['위치 미정 5 → '], ['1', 1]]),
    '질문에 답한 뒤의 지도입니다. 거래 건수와 평점은 비공개, 체인에는 기준을 넘었다는 조건만 남습니다. 지도는 AI 호출 없이 명세를 읽어 스크립트가 그리므로 같은 명세는 같은 배치로 나옵니다.');
  const w = 8.7, h = w * 1005 / 2176;
  s.addImage({ path: A('map-after.png'), x: L, y: 2.1, w, h });
  txt(s, [{ text: '비공개', options: { bold: true, breakLine: true } }, { text: '실제 거래 건수, 평점', options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
    { text: '체인', options: { bold: true, breakLine: true } }, { text: '기준 충족 여부만', options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
    { text: '새 값', options: { bold: true, breakLine: true } }, { text: '운영자 비밀 키 추가', options: {} }],
    { x: L + w + 0.35, y: 2.77, w: CW - w - 0.35, h: 3.8 });
  caption(s, '평점은 10배 정수(45 = 4.5) · “단계 미지정” 행은 위치 미정과 별개', 6.5);
}

// 10 run check
{
  const s = slide('bg-bl', 'RUN CHECK', '비공개 값만 바꿔 실행',
    '실행 확인의 대표 검사(노출)입니다. 다른 입력은 그대로 두고 비공개 입력 하나만 바꿔 여러 번 실행한 뒤 체인 장부 기록을 비교합니다. 기록이 달라도 명세가 그 공개를 허용했다면 실패로 세지 않습니다. 예를 들어 거래 건수 25와 30은 둘 다 20 이상이라 조건 결과는 같아야 하는데, 장부 기록이 다르면 숨긴 실제 수치가 드러난 것입니다(설명용 예). 이 밖에 역산, 경로, 분할 witness, Merkle 경로 검사가 있습니다. 판정은 실행 결과로만 하고 LLM은 판정하지 않습니다.');
  txt(s, '비공개 입력 하나만 바꾸고 나머지는 동일', { x: L, y: 2.15, w: CW, h: 0.4, fontSize: S14, color: TINT, bold: true, align: 'center' });
  const y0 = 2.7, rh = 0.6;
  txt(s, '비공개 입력 = 값 A', { x: L + 0.57, y: y0, w: 3.2, h: rh, valign: 'middle', align: 'right' });
  txt(s, '비공개 입력 = 값 B', { x: L + 0.57, y: y0 + 0.85, w: 3.2, h: rh, valign: 'middle', align: 'right' });
  txt(s, '→', { x: L + 3.97, y: y0, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  txt(s, '→', { x: L + 3.97, y: y0 + 0.85, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  s.addShape(pres.shapes.RECTANGLE, { x: L + 4.67, y: y0, w: 2.6, h: 0.85 + rh, fill: { color: BLUE }, line: { color: BLUE } });
  txt(s, '계약 실행', { x: L + 4.67, y: y0, w: 2.6, h: 0.85 + rh, align: 'center', valign: 'middle', bold: true });
  txt(s, '→', { x: L + 7.27, y: y0, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  txt(s, '→', { x: L + 7.27, y: y0 + 0.85, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  txt(s, '체인 기록 A', { x: L + 8.07, y: y0, w: 3, h: rh, valign: 'middle' });
  txt(s, '체인 기록 B', { x: L + 8.07, y: y0 + 0.85, w: 3, h: rh, valign: 'middle' });
  txt(s, [{ text: '체인 기록이 달라지고, 명세가 허용한 공개가 아니면  →  ', options: {} }, { text: '노출', options: { color: RED, bold: true } }],
    { x: L, y: 4.6, w: CW, h: 0.5, align: 'center' });
  const w2 = (CW - 0.4) / 2;
  [['판정', '실행 결과로만, LLM 판정 없음'], ['통과', '검사 5종에 안 걸렸다는 뜻, 안전 보증 아님']].forEach(([a, b], i) => {
    const x = L + i * (w2 + 0.4);
    rule(s, x, 5.55, w2, false);
    txt(s, a, { x, y: 5.75, w: w2, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    txt(s, b, { x, y: 6.1, w: w2, h: 0.45, align: 'center' });
  });
}

// 11 ticket finding (red glow like Countersign "refused")
{
  const s = slide('bg-red', 'RESULT', T([['좌석 번호 '], ['노출', 1]], RED),
    'Proof Kit 없이 Claude가 쓴 티켓 계약에 "좌석 번호는 입구 직원에게만"이라는 명세를 나중에 붙여 로컬에서 266번 실행한 시험 사례입니다. 실제 서비스 사고가 아닙니다. 숨기기로 한 좌석 번호가 체인 기록에 평문으로 남았고, 지도는 명세, 실제 결과, 수정 요청 문장을 함께 보여 줍니다.');
  const w = CW, h = w * 710 / 2176;
  txt(s, '시험용 티켓 계약 · 로컬 실행 266회', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  s.addImage({ path: A('ticket.png'), x: L, y: 2.75, w, h });
  caption(s, '시험용 티켓 계약 · 명세를 나중에 붙여 266번 실행 · 화면의 “약속” = 명세', 6.3);
}

// 12 planning measure — Countersign big-number cards
{
  const s = slide('bg-tr', 'MEASURE · PLANNING', T([['기획 대화: '], ['낫다는 증거 없음', 1]]),
    '한 번에 하나씩 묻는 방식은 지켰지만, 필수 설계 항목은 Claude 단독이 더 많이 짚었습니다. 양쪽 모두 응답 4번에서 대화를 끊었고, 하나씩 묻는 쪽은 같은 횟수 안에 다룬 항목이 적었습니다. 더 길게 대화했을 때는 재지 않았습니다. 12/10 스킬 버전으로 잰 결과이고, 이후 스킬 수정은 다시 재지 않았습니다.');
  const cols = [L, L + 5.65, L + 6.95, L + 8.35];
  const hy = 2.15;
  txt(s, '지표', { x: cols[0], y: hy, w: 5, h: 0.35, fontSize: S14, bold: true });
  txt(s, 'Proof Kit', { x: cols[1], y: hy, w: 1.2, h: 0.35, fontSize: S14, bold: true, color: TINT, align: 'right' });
  txt(s, 'Claude 단독', { x: cols[2], y: hy, w: 1.4, h: 0.35, fontSize: S14, bold: true, align: 'right' });
  txt(s, '해석', { x: cols[3] + 0.3, y: hy, w: 3, h: 0.35, fontSize: S14, bold: true });
  const rows = [['응답 1회당 평균 질문 수', '1.0', '3.6', '한 번에 하나씩 묻기 확인', false],
    ['필수 설계 항목 36개 중 짚은 수 · 응답 4회 기준', '22', '31', 'Claude 단독이 더 많이', true],
    ['말하지 않은 우려 9개 중 · 시나리오당 평균', '7.0', '7.3', '차이 작음', false]];
  rows.forEach(([a, p, c, n, b], i) => {
    const y = 2.6 + i * 1.0;
    rule(s, L, y, CW, false);
    txt(s, a, { x: cols[0], y: y + 0.25, w: 5.5, h: 0.5, bold: b });
    txt(s, p, { x: cols[1], y: y + 0.25, w: 1.2, h: 0.5, fontFace: OUT, bold: b, align: 'right' });
    txt(s, c, { x: cols[2], y: y + 0.25, w: 1.4, h: 0.5, fontFace: OUT, bold: b, align: 'right' });
    txt(s, n, { x: cols[3] + 0.3, y: y + 0.25, w: CW - 8.65, h: 0.5, bold: b });
  });
  caption(s, '12/10 버전 · 새 시나리오 6건 · 사전 기준 불통과 · Claude 단독 = Proof Kit 없이 쓴 Claude · 사용자 역할과 채점은 모델');
}

// 13 engine measure
{
  const s = slide('bg-bl', 'MEASURE · RUN CHECK', T([['실행 확인 '], ['블라인드 시험', 1]]),
    'S1–S10은 봉인한 시험 세트 이름입니다. S1이 사전 등록한 본 측정이고 S2–S10은 판정을 바꾸지 않는 추가 측정입니다. 결함을 넣은 계약과 고친 계약 40쌍을 엔진을 보지 않은 모델이 썼습니다. 수정 버전 실패는 사람이 하나씩 보지 않은 원시 개수입니다. 재측정은 놓친 이유를 보고 엔진을 고친 뒤 같은 40쌍을 다시 돌린 것이라 새 측정이 아닙니다. 엔진 수정으로 시험 가능한 결함이 2개 늘어 분모가 53이 되었습니다. S2–S10의 찾음 판정은 사전 문자열 규칙만으로는 6/47이고, 나머지는 결과를 본 측정 세션 초안을 사용자가 확정했습니다. 작성 격리에도 빈틈이 있었습니다(README 기록).');
  txt(s, '시험 가능한 결함 중 찾은 수', { x: L, y: 2.15, w: CW, h: 0.4, align: 'center' });
  txt(s, '33 / 51', { x: L, y: 2.55, w: CW, h: 1.2, fontFace: OUT, fontSize: S72, bold: true, valign: 'middle', align: 'center' });
  [['S1 · 사전 등록 본 측정', '2 / 4', '수정 버전 실패 9건', 2.42], ['S2–S10 · 추가 측정 · 사후 판정 포함', '31 / 47', '수정 버전 실패 25건', 6.92]].forEach(([lab, n, f, gx]) => {
    rule(s, gx, 4.3, 4.0, false);
    txt(s, lab, { x: gx, y: 4.55, w: 4.0, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    txt(s, n, { x: gx, y: 4.95, w: 4.0, h: 0.8, fontFace: OUT, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
    txt(s, f, { x: gx, y: 5.85, w: 4.0, h: 0.45, align: 'center' });
  });
  caption(s, '취약 버전·수정 버전 계약 40쌍 · 작성 모델은 실행 확인 코드를 보지 않음 · 수정 버전 실패 = 수정 버전 계약에서 나온 실패, 사람이 하나씩 보지 않은 원시 개수 · 재측정(블라인드 아님, 실행 확인 수정 뒤 같은 40쌍) 41 / 53 · 실패 31건 중 16건은 수정 버전에 남은 실제 결함으로 보임(모델 판독, 사람 확인 전)');
}

// 14 limits — stacked bar
{
  const s = slide('bg-red', 'LIMITS', T([['시험 범위 '], ['51 / 108', 1]], RED),
    '삽입한 결함 108개 중 51개만 엔진으로 시험할 수 있었고, 그 안에서 33개를 찾았습니다. 전체 108개 기준으로는 33개입니다. 사전 목표였던 수정 버전 실패 0건은 S1(9건)과 S2–S10(25건) 모두 달성하지 못했습니다. 측정 기록과 엔진 한계는 README에 공개했습니다.');
  txt(s, '삽입한 결함 108개', { x: L, y: 2.15, w: CW, h: 0.4, align: 'center' });
  const segs = [[33, '33', '찾음', BLUE, 0], [18, '18', '시험 가능, 못 찾음', BLUE, 55], [21, '21', '회로 시험 못 함', WH, 90], [36, '36', '지원하지 않는 공격 유형', WH, 90]];
  let x = L; const y = 3.45, h = 1.0;
  segs.forEach(([v, n, lab, col, tr]) => {
    const w = CW * v / 108;
    s.addShape(pres.shapes.RECTANGLE, { x, y, w: w - 0.05, h, fill: { color: col, transparency: tr }, line: { color: col === BLUE ? BLUE : WH, transparency: col === BLUE ? 0 : 75, width: 0.75 } });
    txt(s, n, { x, y, w: w - 0.05, h, fontFace: OUT, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
    txt(s, lab, { x, y: y + h + 0.15, w: w - 0.05, h: 0.4, fontSize: S14, align: 'center' });
    x += w;
  });
  const w51 = CW * 51 / 108;
  s.addShape(pres.shapes.LINE, { x: L, y: 3.2, w: w51 - 0.05, h: 0, line: { color: TINT, width: 1.5 } });
  txt(s, '시험 가능 51', { x: L, y: 2.8, w: w51 - 0.05, h: 0.35, fontSize: S14, color: TINT, bold: true, align: 'center' });
  const w2 = (CW - 0.4) / 2;
  [['33 / 51은 시험 가능 범위 안의 결과', '전체 108개 기준으로는 33 / 108', WH], ['사전 목표 미달', '수정 버전 실패 0건 목표 → 실제 34건', RED]].forEach(([a, b, c], i) => {
    const xx = L + i * (w2 + 0.4);
    rule(s, xx, 5.35, w2, false);
    txt(s, a, { x: xx, y: 5.55, w: w2, h: 0.5, bold: true, color: c, align: 'center' });
    txt(s, b, { x: xx, y: 6.1, w: w2, h: 0.5, align: 'center' });
  });
}

// 15 scope vs midnight-expert (checked midnight-expert cbb5607, 2026-12-10)
{
  const s = slide('bg-tr', 'SCOPE', 'midnight-expert와 범위 구분',
    '앞 장의 108개를 Proof Kit가 정한 구분으로 다시 나눈 것입니다. midnight-expert의 /audit-compact는 LLM 검토자가 위협 목록에 따라 코드를 읽고, Critical·High 지적은 midnight-verify로 넘깁니다. 지적에 따라 대상 계약, 작은 시험 계약, 소스 조사로 확인하며 판단 불가로 끝날 수 있습니다(12/10 커밋 cbb5607 기준). Proof Kit는 사칭·권한과 거짓 witness 값, 호출자가 주는 시각 값을 midnight-expert 범위로 두었고 이 18개입니다. midnight-expert가 이 18개를 실제로 잡는지는 돌려 보지 않았습니다. Proof Kit는 프라이버시 명세를 기준으로, LLM 없이 계약을 비공개 입력만 바꿔 여러 번 실행하고 장부 기록을 비교합니다. 시험 가능한 51개 중 33개를 찾았습니다. 나머지 39개는 연결 14개, 회로를 시험하지 못한 21개, 분류표에 없는 결함 4개(상태 재사용, 이중 사용 등)입니다. midnight-expert 목록에도 노출·연결 항목이 있어 영역은 겹치고, 다른 점은 명세를 기준으로 실행 결과로만 판정한다는 것입니다.');
  const cs = [['midnight-expert 범위로 둔 것 · 미검증', '18', '사칭·권한 8 · 거짓 witness 값·호출자 시각 10', 'LLM 코드 검토, 심각한 지적은 midnight-verify로 검증', false],
    ['Proof Kit 실행 확인', '51', '시험 가능 · 그중 33 찾음', '명세 기준, LLM 없이 계약을 비공개 입력만 바꿔 실행', true],
    ['Proof Kit가 아직 시험 못 함', '39', '연결 14 · 회로 시험 못 함 21 · 분류표 밖 4', '엔진이 표현하지 못하거나 실행하지 못한 결함', false]];
  const gap = 0.4, w = (CW - 2 * gap) / 3;
  cs.forEach(([hd, n, sub, d, hl], i) => {
    const x = L + i * (w + gap), y = 2.75;
    rule(s, x, y, w, hl);
    txt(s, hd, { x, y: y + 0.3, w, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    txt(s, n, { x, y: y + 0.7, w, h: 0.9, fontFace: OUT, fontSize: S40, bold: true, align: 'center', valign: 'middle', color: hl ? TINT : WH });
    txt(s, sub, { x, y: y + 1.7, w, h: 0.35, fontSize: S14, align: 'center' });
    txt(s, d, { x: x + 0.15, y: y + 2.2, w: w - 0.3, h: 1.0, align: 'center' });
  });
  caption(s, 'midnight-expert 12/10 커밋 기준 · 구분은 Proof Kit가 정함 · midnight-expert 목록에도 노출·연결 항목 있음 · 108개에 돌려 보지 않음', 6.4);
}

// 16 roadmap (user 12/13 request; only confirmed items)
{
  const s = slide('bg-tr', 'ROADMAP', '고도화 계획',
    '다음에 할 일입니다. Proof Kit는 midnight-expert에 새 플러그인으로 기여하는 것이 목표입니다. 명세를 저장하면 훅이 지도를 자동으로 다시 그리는 기능은 들어가 있지만, 실제 Claude Code 세션에서 동작하는지는 아직 확인하지 못했습니다. 지도에는 아직 안 보이는 명세 항목(단계별 보관 값 등)이 있습니다. 지금까지 대화 시험의 사용자는 모두 모델이었고, 저장소를 만들지 않은 사람이 설치부터 지도 읽기까지 해 보는 시험이 남았습니다. 실행 확인은 앞 호출 인자에 따라 열리는 노출과 두 회로를 합쳐야 드러나는 노출을 아직 못 찾습니다.');
  const rows = [['기여', 'midnight-expert에 새 플러그인으로 기여'],
    ['지도 실시간 반영', '명세를 저장하면 지도 자동 갱신, 실제 세션 확인'],
    ['지도 표시 범위', '지금 지도에 안 보이는 명세 항목까지 표시'],
    ['사람이 직접 쓰는 시험', '설치부터 지도 읽기까지, 모델이 아닌 사람으로'],
    ['실행 확인 범위', '앞 호출 인자, 두 회로 조합에 따른 노출 시험']];
  rows.forEach(([d, q], i) => srow(s, 2.2 + i * 0.94, d, q, null, true));
}

// 17 closing — install + feedback
{
  const s = pres.addSlide({ masterName: 'bg-cover' });
  txt(s, '설치와 피드백', { x: L, y: 0.95, w: CW, h: 0.85, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
  s.addShape(pres.shapes.RECTANGLE, { x: 5.67, y: 1.95, w: 2.0, h: 2.0, fill: { color: WH }, line: { color: WH } });
  s.addImage({ path: A('qr.png'), x: 5.75, y: 2.03, w: 1.84, h: 1.84 });
  txt(s, 'github.com/THISISMYCOSMOS/krnightforce', { x: L, y: 4.25, w: CW, h: 0.4, fontFace: OUT, align: 'center' });
  txt(s, '/plugin marketplace add THISISMYCOSMOS/krnightforce\n/plugin install proof@krnightforce', { x: 3.69, y: 4.85, w: 6.3, h: 0.8, fontFace: MONO, fontSize: S14, lineSpacingMultiple: 1.3 });
  rule(s, 2.97, 5.75, 7.4, false);
  txt(s, '지도만 보고 앱의 데이터 흐름과 공개 범위를 파악할 수 있었나요?\n확인하고 싶었는데 지도에 없던 정보가 있었나요?', { x: L, y: 6.0, w: CW, h: 0.9, align: 'center', lineSpacingMultiple: 1.2 });
  logo(s);
  s.addNotes('Midnight 앱을 만들어 본 분의 피드백이 필요합니다. 사람이 직접 쓰는 시험은 아직 하지 않았고, 다음 일입니다.');
}

pres.writeFile({ fileName: process.argv[2] || 'deck.pptx' }).then(f => console.log('wrote', f));
