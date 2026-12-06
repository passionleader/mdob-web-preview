# 해변의 꿈 · Render 테스트 사이트

홈페이지 UI와 앱 배포를 확인하는 공개 사본입니다. 후기·공지·갤러리는 테스트용으로 구성했습니다. 예약과 결제는 이 사이트에서 처리하지 않습니다. 사진과 게시글을 바꿔도 실제 운영 사이트에는 반영되지 않습니다.

## Render 설정

**New → Web Service**에서 이 저장소의 `main` 브랜치를 연결합니다.

| 설정 | 값 |
| --- | --- |
| Runtime | Node |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Health Check Path | `/healthz` |
| 환경 변수 `HOST` | `0.0.0.0` |
| 환경 변수 `NODE_ENV` | `test` |
| 환경 변수 `TRUST_PROXY` | `1` |

테스트 사이트는 Render가 제공하는 `RENDER_EXTERNAL_URL`을 사용합니다. Render 무료 인스턴스에서는 재배포나 재시작 이후 SQLite와 업로드가 초기화될 수 있습니다.

로컬에서 실행할 때는 Node.js 24와 `npm ci`, `npm start`를 사용합니다. 기본 주소는 http://127.0.0.1:3000 입니다.
