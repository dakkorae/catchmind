# 처음 설정 (약 5분)

기존 보드게임과 같은 Firebase 프로젝트(`mahe-for-mobile`)를 씁니다. 익명 로그인과 데이터베이스는 이미 켜져 있으므로 두 가지만 하면 됩니다.

## 1. 보안 규칙 게시

1. [Firebase 콘솔](https://console.firebase.google.com) → `mahe-for-mobile` → **Realtime Database** → **규칙** 탭을 엽니다.
2. 지금 있는 규칙을 메모장에 복사해 둡니다. (되돌릴 때 필요합니다)
3. 규칙 안의 게임 이름이 `mahe`, `telestration`, `liar_everyone`, `liar_family`, `onecard`, `halligalli`뿐인지 확인합니다. **다른 이름이 더 있으면 멈추세요.** 그대로 게시하면 그 게임이 안 되니 먼저 이 파일에 합쳐야 합니다.
4. 모두 지우고 [`database.rules.json`](database.rules.json) 전체를 붙여넣은 뒤 **게시**를 누릅니다.

## 2. GitHub Pages 켜기

1. [저장소 Pages 설정](https://github.com/dakkorae/catchmind/settings/pages)을 엽니다.
2. **Source: Deploy from a branch**, **Branch: `main`**, **`/ (root)`** → **Save**
3. 1~3분 뒤 https://dakkorae.github.io/catchmind/ 가 열립니다.

## 3. 확인

1. 크롬북에서 방을 만들고 휴대폰 두 대로 QR을 찍어 들어옵니다.
2. 한 판을 해 보고 방을 닫습니다.

한 컴퓨터로 시험할 때는 학생 쪽을 **시크릿 창**으로 여세요. 같은 브라우저의 다른 탭은 선생님으로 인식됩니다.

| 증상 | 해결 |
|---|---|
| "서버가 요청을 거절했어요" | 1단계 규칙 게시를 다시 확인 |
| "익명 로그인이 꺼져 있어요" | 콘솔 → Authentication → 로그인 방법 → 익명 켜기 |
| 고친 내용이 안 보임 | 1~2분 뒤 새로고침 |
