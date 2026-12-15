import sys; import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# Usage: python3 do_maps.py ../src/a a   (Korean screenshots in, English ones out). Needs Pretendard OTF fonts in FD.
from relabel import Img
src, dst = sys.argv[1], sys.argv[2]
LINE = lambda p: p[2] > 170 and p[0] < 60 and p[1] < 150
S = 2176/2000

def header(m, y1, y2, priv, pub_runs):
    m.text((960, y1-18, 1185, y1+18), '비공개 0개', priv, align='right', weight='s')
    m.text((960, y2-18, 1185, y2+18), '내 기기와 증명 내부', 'My device & inside the proof', align='right')
    m.text((1235, y1-18, 1700, y1+18), '공개 0개', pub_runs, align='left', weight='s')
    m.text((1235, y2-18, 1700, y2+18), '누구나 볼 수 있는 체인 기록', 'Chain record anyone can see', align='left')

# ---- map-before
m = Img(f'{src}/map-before.png', S)
header(m, 38, 73, 'Private 0', 'Public 0')
m.text((70, 155, 400, 195), '판매자의 실제 거래 건수와 평점', "Vouch for the seller's actual", weight='s')
m.text((70, 198, 400, 235), '보증', 'trade count and rating', weight='s')
m.text((70, 238, 400, 268), '앱 운영자', 'App operator')
for y in (211, 382, 535, 680):
    m.text((1235, y-18, 1700, y+18), '체인에 남는 값 없음', 'Nothing left on chain')
m.text((70, 350, 400, 385), '신뢰 배지 받기', 'Get a trust badge', weight='s')
m.text((70, 388, 400, 420), '판매자', 'Seller')
m.text((70, 502, 400, 537), '판매자 배지 확인', 'Check seller badge', weight='s')
m.text((70, 540, 400, 572), '구매자', 'Buyer')
m.text((70, 652, 400, 690), '단계 미지정', 'No step assigned', weight='s')
m.text((70, 693, 400, 725), '5개', '5 values')
m.chips([(770, 730, 920, 795), (918, 730, 1135, 795), (1132, 730, 1282, 795), (1280, 730, 1450, 795), (1450, 730, 1650, 795)],
        ['거래 건수', '평균 평점 (x10)', '자격 난수', '판매자 비밀', '판매자 앱 계정'],
        ['Trade count', 'Avg rating (x10)', 'Credential nonce', 'Seller secret', 'Seller app account'], 'center', keep=LINE)
m.save(f'{dst}/map-before.png')

# ---- map-after
m = Img(f'{src}/map-after.png', S)
header(m, 36, 71, 'Private 5', 'Public 0 · Condition 2')
m.text((70, 153, 400, 193), '판매자의 실제 거래 건수와 평점', "Vouch for the seller's actual", weight='s')
m.text((70, 196, 400, 233), '보증', 'trade count and rating', weight='s')
m.text((70, 236, 400, 266), '앱 운영자', 'App operator')
for y in (208, 785):
    m.text((1235, y-18, 1700, y+18), '체인에 남는 값 없음', 'Nothing left on chain')
m.text((70, 347, 400, 382), '신뢰 배지 받기', 'Get a trust badge', weight='s')
m.text((70, 386, 400, 418), '판매자', 'Seller')
m.text((70, 553, 400, 588), '판매자 배지 확인', 'Check seller badge', weight='s')
m.text((70, 592, 400, 624), '구매자', 'Buyer')
m.text((70, 757, 400, 795), '단계 미지정', 'No step assigned', weight='s')
m.text((70, 798, 400, 830), '4개', '4 values')
for y in (409, 615):
    m.chips([(812, y-32, 958, y+32), (960, y-32, 1178, y+32)], ['거래 건수', '평균 평점 (x10)'], ['Trade count', 'Avg rating (x10)'], 'right')
for y in (374, 444, 580, 650):
    ko = '조건만 증명 · 거래 건수, 20 이상' if y in (374, 580) else '조건만 증명 · 평균 평점 (x10), 45 이상'
    en = 'Condition only · Trade count, 20+' if y in (374, 580) else 'Condition only · Avg rating (x10), 45+'
    m.chips([(1275, y-33, 1730, y+33)], [ko], [en], 'left')
m.chips([(660, 755, 806, 818), (808, 755, 975, 818), (977, 755, 1178, 818)], ['자격 난수', '판매자 비밀', '운영자 비밀 키'],
        ['Credential nonce', 'Seller secret', 'Operator secret key'], 'right')
m.chips([(1110, 836, 1310, 897)], ['판매자 앱 계정'], ['Seller app account'], 'center', keep=LINE)
m.save(f'{dst}/map-after.png')

# ---- ticket
m = Img(f'{src}/ticket.png', S)
m.text((960, 25, 1185, 60), '비공개 0개', 'Private 2', align='right', weight='s')
m.text((960, 60, 1185, 95), '내 기기와 증명 내부', 'My device & inside the proof', align='right')
m.text((1235, 25, 1700, 60), '공개 0개 · 약속과 다름 1개', [('Public 0 · ', None, None), ('Off-spec 1', (255, 107, 107), None)], weight='s', color=(255, 255, 255))
m.text((1235, 60, 1700, 95), '누구나 볼 수 있는 체인 기록', 'Chain record anyone can see')
m.text((70, 160, 400, 195), '티켓 발급', 'Issue ticket', weight='s')
m.text((70, 198, 400, 230), '주최자', 'Organizer')
m.chips([(830, 158, 978, 222), (978, 158, 1178, 222)], ['좌석 번호', '티켓 주인 비밀'], ['Seat number', 'Ticket owner secret'], 'right')
m.chips([(1275, 153, 1735, 225)], ['좌석 번호 · 원래 값이 체인에 그대로 남음'], ['Seat number · Raw value stays on chain'], 'left')
m.chips([(1135, 238, 1285, 300)], ['주인 열쇠'], ['Owner key'], 'center', keep=LINE)
m.text((100, 365, 600, 402), '좌석 번호 · 약속과 다름', 'Seat number · Off-spec', weight='s')
m.text((100, 428, 300, 465), '실제 결과', 'Actual result')
m.text((100, 482, 300, 518), '약속', 'Spec')
m.text((100, 533, 300, 570), '다음 행동', 'Next step')
m.text((100, 586, 300, 625), '수정 요청', 'Fix request')
m.text((310, 428, 1200, 465), '체인에 좌석 번호 값의 평문이 그대로 남습니다.', 'The seat number stays on chain in plaintext.')
m.text((310, 482, 1200, 518), '좌석 번호는 장부에서 숨김, 입구 직원만 봄', 'Seat number hidden from the ledger, seen only by gate staff')
m.text((310, 533, 1200, 570), '좌석 번호 값은 커밋으로 가리고, 평문은 사용자 기기에만 보관하세요.', "Hide the seat number behind a commitment; keep the plaintext only on the user's device.")
m.chips([(318, 580, 1135, 648)], ['체인 기록에서 「좌석 번호」 값이 드러났어. 약속대로 숨기도록 고쳐 줘. (복사)'],
        ['"Seat number" shows in the chain record. Fix it to stay hidden per the spec. (Copy)'], 'left')
m.save(f'{dst}/ticket.png')

# ---- cover chips (native scale)
m = Img(f'{src}/cover-chips1.png', 1)
m.chips([(68, 62, 222, 126), (228, 62, 458, 126)], ['거래 건수', '평균 평점 (x10)'], ['Trade count', 'Avg rating (x10)'], 'right')
m.chips([(565, 12, 1000, 94)], ['조건만 증명 · 거래 건수, 20 이상'], ['Condition only · Trade count, 20+'], 'left')
m.chips([(565, 97, 1060, 178)], ['조건만 증명 · 평균 평점 (x10), 45 이상'], ['Condition only · Avg rating (x10), 45+'], 'left')
m.save(f'{dst}/cover-chips1.png')
