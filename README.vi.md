<div align="center">

<img src="docs/images/logo.png" width="96" height="96" alt="News Radar">

# News Radar

**Tin lỗ hổng, AI, công nghệ và ưu đãi cho dân công nghệ, mỗi sự kiện một tin, bằng tiếng Việt**

40 nguồn · 4 mục · chấm mức quan trọng 1 đến 5 · tin khẩn báo về Telegram · vận hành 0 đồng

[English](README.md) · **Tiếng Việt**

<img alt="Node.js 24+" src="https://img.shields.io/badge/Node.js-%E2%89%A524-339933?logo=nodedotjs&logoColor=white"> <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white"> <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white"> <img alt="SQLite" src="https://img.shields.io/badge/SQLite-FTS5-003B57?logo=sqlite&logoColor=white"> <img alt="RSS, API, MCP" src="https://img.shields.io/badge/RSS%20%C2%B7%20API%20%C2%B7%20MCP-open-2563EB"> <img alt="Last commit" src="https://img.shields.io/github/last-commit/khninh22/newsRadar?color=2563EB">

**[Mở trang web đang chạy →](https://tinradar.pages.dev)**

</div>

<p align="center"><img src="docs/images/overview.png" width="900" alt="News Radar"></p>

News Radar gom tin về lỗ hổng, AI, công nghệ và ưu đãi cho dân công nghệ từ 40 luồng tin, gộp các bài cùng một sự kiện thành một tin, viết tiêu đề và tóm tắt tiếng Việt, chấm mỗi tin từ 1 đến 5, rồi báo vài tin khẩn về Telegram của bạn. Trang web chứa mọi tin, có lọc và tìm kiếm.

Radar chạy 24/24 trên một máy chủ nhỏ và không tốn đồng nào để vận hành.

- Web đang chạy: <https://tinradar.pages.dev> (không cần đăng nhập, ai có link cũng xem được)
- Tài liệu thiết kế: [đặc tả](docs/superpowers/specs/2026-12-20-news-radar-design.md), [kế hoạch giai đoạn 1](docs/superpowers/plans/2026-12-20-news-radar-phase-1.md), [kế hoạch giai đoạn 2](docs/superpowers/plans/2026-12-21-news-radar-phase-2.md), [ghi chú sản phẩm](PRODUCT.md), [giao diện web](DESIGN.md)

Tài liệu trong `docs/`, chú thích trong `config.yaml` và `sources.yaml`, cùng mọi câu chữ của bot và web đều bằng tiếng Việt. Mã và chú thích trong mã bằng tiếng Anh.

## Mục lục

1. [Radar làm gì](#radar-làm-gì)
2. [Cách hoạt động](#cách-hoạt-động)
3. [Nguồn tin](#nguồn-tin)
4. [Cài đặt](#cài-đặt)
5. [Trang web](#trang-web)
6. [Bot Telegram và trang Cài đặt](#bot-telegram-và-trang-cài-đặt)
7. [RSS, API và MCP](#rss-api-và-mcp)
8. [Chỉnh trong file](#chỉnh-trong-file)
9. [Máy chủ](#máy-chủ)
10. [Chi phí](#chi-phí)
11. [Sao lưu và khôi phục](#sao-lưu-và-khôi-phục)
12. [Phát triển](#phát-triển)
13. [Bố cục mã](#bố-cục-mã)

## Radar làm gì

| Phần | Bạn có gì |
|---|---|
| Bốn mục | Lỗ hổng, AI, Công nghệ, Ưu đãi (credit cloud và AI, phần mềm, công cụ dev, khóa học, VPS, tên miền). Không nhận game và đồ vật lý |
| Mỗi sự kiện một tin | Nhiều nguồn đưa cùng một sự kiện thì gộp thành một tin, có liệt kê từng bài |
| Tiếng Việt | Tiêu đề, tóm tắt 2 đến 3 câu và lý do chấm điểm, do AI viết. Bài gốc luôn cách một lần bấm |
| Chấm điểm | Mức quan trọng từ 1 đến 5. Tin 1 và 2 điểm không hiện trong danh sách, trừ khi bạn bật lên |
| Dữ kiện | Mã CVE; với ưu đãi là giá trị, mã, ngày hết hạn và vùng áp dụng. Dữ kiện không có trong bài gốc bị bỏ |
| Telegram | Báo ngay tin vượt ngưỡng, mỗi ngày một bản tin, và nút 👍 👎 để radar học |
| Web | Tổng quan, danh sách có lọc và tìm kiếm, trang từng tin, tình trạng từng nguồn, Cài đặt cho chủ radar |
| Thêm cho tin quan trọng | Ý chính của bài (3 đến 5 ý) và tóm tắt thảo luận trên Hacker News |
| Cho chương trình khác | RSS, API JSON và máy chủ MCP, chỉ đọc |

## Cách hoạt động

```
40 nguồn ──> lấy tin ──> SQLite ──> AI (dịch, chấm điểm) ──> gộp tin trùng ──> tính điểm ──> Telegram
                            │
                            └──> máy chủ web (Hono, cổng 4600) ──> đường hầm ──> Cloudflare ──> trình duyệt
```

Một chương trình Node.js ([src/main.ts](src/main.ts)) làm tất cả. Mỗi phút nó chạy một vòng ([src/cycle.ts](src/cycle.ts)). Một vòng gồm các bước dưới đây, theo đúng thứ tự; bước nào lỗi thì được ghi lại, các bước còn lại vẫn chạy.

1. **Lấy tin.** Mỗi nguồn được đọc theo lịch riêng (10, 15 hoặc 60 phút một lần). Luồng tin không đổi thì bỏ qua nhờ `ETag`. Sau mỗi lần lỗi, thời gian chờ tăng gấp đôi; từ lần hỏng thứ ba liên tiếp nguồn mới bị coi là lỗi, và bot sẽ báo nếu nó cứ lỗi mãi. Bài có link đã biết thì nhập vào tin sẵn có.
2. **Gắn nhãn.** Tin có từ khóa đang theo dõi hoặc đang chặn được đánh dấu.
3. **Gửi.** Cái gì đang chờ thì gửi lên Telegram. Bước này chạy trước bước AI nên tin khẩn không phải chờ AI: một lỗ hổng mới vào danh sách đang bị khai thác của CISA được báo ngay.
4. **AI.** Tin được gửi cho AI theo lô, mỗi lô tối đa 10 tin. Lô đi khi đầy, hoặc sau 5 phút (lỗ hổng, ưu đãi) hay 20 phút (AI, công nghệ). Các dịch vụ trong `config.yaml` được thử từ trên xuống, mỗi dịch vụ trong hạn mức ngày của nó. Lô lỗi thì chia đôi (10, 5, 2, 1). Có câu trả lời rồi, hai tin kể cùng một sự kiện sẽ được gộp ([src/twins.ts](src/twins.ts)).
5. **Gắn nhãn** lần nữa, vì tiêu đề tiếng Việt có thể chứa từ mà tiêu đề gốc không có.
6. **Tính điểm.** `điểm = mức quan trọng × 2 + độ tin cậy của nguồn (1 đến 3) + số nguồn khác cùng đưa (tối đa 3)`. Tin đạt ngưỡng của mục mình thì vào hàng chờ gửi Telegram, tin có từ khóa theo dõi cũng vậy. 👍 và 👎 của bạn cộng hoặc trừ tối đa 2 điểm. Tin chờ AI quá 30 phút thì được tính với mức quan trọng 3.
7. **Bản tin.** Mỗi ngày một lần, vào giờ bạn chọn, 8 tin hay nhất của 24 giờ qua được xếp thành một tin nhắn.
8. **Gửi** lần nữa.
9. **Thảo luận.** Radar tìm xem Hacker News nói gì về tin. Chủ đề từ 30 bình luận trở lên được AI tóm tắt, tối đa 12 tin mỗi ngày.
10. **Ý chính.** Mỗi vòng, radar đọc bài gốc của một tin quan trọng và viết 3 đến 5 ý, tối đa 60 lượt mỗi ngày.

Vài điều nên biết:

- **Lần chạy đầu không báo gì.** Radar chỉ lưu những gì các luồng tin đang có. Từ đó trở đi chỉ tin mới mới được báo.
- **Chỉ một bản được chạy.** Chương trình khóa cơ sở dữ liệu, nên bản thứ hai sẽ dừng thay vì gửi mọi thứ hai lần.
- **Không có khóa AI** thì tin giữ nguyên tiếng gốc và được tính với mức quan trọng 3.
- **Tin cũ bị xóa sau 90 ngày** (`retention_days`), trừ tin người đọc đã lưu.
- **Dữ liệu** là một file SQLite, `data/radar.db`. Tìm kiếm dùng SQLite FTS5 và không phân biệt dấu, nên gõ "lo hong" vẫn ra "Lỗ hổng".
- **Việc tải trang được chặn kỹ.** Địa chỉ gõ vào trang Cài đặt không thể chạm tới mạng nội bộ; việc kiểm tra nằm ngay trên kết nối.

## Nguồn tin

Cả 40 nguồn nằm trong [sources.yaml](sources.yaml). Radar chỉ nhận nguồn đông người đọc.

| Mục | Nguồn |
|---|---|
| Lỗ hổng (11) | CISA KEV, GitHub Advisories, BleepingComputer, The Hacker News, Krebs on Security, SANS ISC, SecurityWeek, Aikido, The Record, CyberScoop, Dark Reading |
| AI (8) | OpenAI, Google DeepMind, Hugging Face, HF Daily Papers, Simon Willison, The Decoder, The Verge, MIT Technology Review |
| Công nghệ (8) | Hacker News, TechCrunch, GitHub Changelog, InfoQ, Cloudflare, Ars Technica, GitHub Trending, một kênh Telegram công khai |
| Ưu đãi (13) | OzBargain (4 luồng), V2EX Deals, model miễn phí trên OpenRouter, Vercel, Cloudflare Changelog, AWS, Google Developers, 9to5Google, Slickdeals, một kênh Telegram công khai |

Các loại nguồn: `rss`, `cisa_kev`, `github_advisories`, `hf_papers`, `openrouter_free`, `github_trending`, `telegram_public`. Mỗi nguồn có độ tin cậy 1 (cộng đồng), 2 (báo uy tín hoặc tin đã qua bình chọn) hoặc 3 (chính thức), và có thể có `block` (bỏ bài có các từ này trong tiêu đề) hoặc `only` (chỉ nhận bài có các từ này trong tiêu đề).

## Cài đặt

Cần Node.js 24 trở lên.

1. Cài thư viện: `npm install`
2. Chạy thử, không cần khóa nào: `npm run dry-run`. Lệnh này đọc luồng tin thật một lượt rồi in tình trạng từng nguồn, không gửi và không lưu gì.
3. Chép `.env.example` thành `.env`.
4. Tạo bot: nhắn `/newbot` cho [@BotFather](https://t.me/BotFather), chép token vào `TELEGRAM_BOT_TOKEN`.
5. Tạo khóa miễn phí tại [console.groq.com](https://console.groq.com), chép vào `GROQ_API_KEY`. Khóa Gemini không bắt buộc.
6. Chạy `npm run build`, rồi `npm start`. Nhắn `/start` cho bot để lấy ID chat, điền vào `TELEGRAM_CHAT_ID`, rồi chạy `npm start` lần nữa.

Sau đó mở <http://localhost:4600>. Xem trang Limits trong tài khoản Groq và sửa hạn mức trong `config.yaml` cho khớp.

| Biến trong `.env` | Ý nghĩa |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token lấy từ @BotFather. Bắt buộc |
| `TELEGRAM_CHAT_ID` | Chat của bạn. Bot không trả lời ai khác |
| `GROQ_API_KEY` | Dịch vụ AI thứ nhất |
| `GEMINI_API_KEY` | Dịch vụ AI thứ hai, không bắt buộc. Phần Ý chính của bài chỉ dùng dịch vụ cuối danh sách trong `config.yaml`, tức dịch vụ này |
| `WEB_URL` | Chỉ điền trên máy chủ: địa chỉ công khai. Có giá trị thì ai có link cũng xem được web |

| Lệnh | Việc |
|---|---|
| `npm start` | Chạy radar và web |
| `npm run dry-run` | Một vòng với luồng tin thật, không gửi và không lưu gì |
| `npm run build` | Dựng ứng dụng web vào `dist/web` |
| `npm test` | Dựng ứng dụng web rồi chạy toàn bộ test |
| `npm run check` | Kiểm tra kiểu, rồi chạy toàn bộ test |

## Trang web

<p align="center"><img src="docs/images/news.png" width="900" alt="Danh sách tin bên cạnh tin nổi bật"></p>

Các trang: **Tin** (`/tin`, danh sách), **Tổng quan** (`/tong-quan`), trang một tin (`/s/<số>`), **Tình trạng** (`/status`, tình trạng của radar) và **Cài đặt** (`/cai-dat`, chỉ chủ radar). Trình duyệt phải bật JavaScript.

- **Tổng quan** cho xem số tin 24 giờ, biểu đồ 14 ngày, tin nổi bật, ưu đãi sắp hết hạn và tình trạng nguồn.
- **Các bộ lọc cộng dồn:** mục, ngày, lọc nhanh và nguồn. Số bên cạnh là số tin sẽ hiện nếu bấm vào. Bấm lại để bỏ. Ô tìm kiếm luôn tìm trong mọi tin.
- **Lọc nhanh:** đang nóng, quan trọng, đang bị khai thác, có mã, sắp hết hạn, đã báo Telegram, đã lưu.
- **Đang nóng** xếp tin 3 ngày qua theo số nguồn cùng đưa, rồi tới số điểm trên Hacker News (từ 100 điểm trở lên thì một nguồn cũng tính).
- **Dải lịch** trên danh sách lọc theo ngày. Số nhỏ là số tin của ngày đó.
- **Tin đã lưu và đã đọc** là riêng của từng trình duyệt (mỗi địa chỉ mạng mở được tối đa 50 trình duyệt mới một ngày), mất khi xóa cookie hoặc không mở web quá 90 ngày. Tin đã lưu không bị xóa sau 90 ngày.
- **Lá cờ** dưới giờ đăng nghĩa là tin được chấm 4/5; cờ đỏ là 5/5.
- **Tin nhỏ** (1/5 hoặc 2/5) không hiện. Bật công tắc **Tin nhỏ** để xem. Tìm kiếm và mục Đã lưu luôn hiện mọi tin.
- **Trang một tin** có tiêu đề gốc, tóm tắt, ý chính, lý do chấm điểm, dữ kiện, từng nguồn đưa tin, cộng đồng nói gì và tin liên quan.
- Trang đang mở tự xem có tin mới mỗi 5 phút và hiện nút để tải.
- `Ctrl K` mở bảng đi nhanh tới trang, mục, nguồn hoặc đổi màu nền.
- Phím tắt trên màn hình rộng: `/` tìm kiếm, `j` và `k` chuyển tin, `s` lưu, `Esc` đóng tin.

## Bot Telegram và trang Cài đặt

Bot chỉ trả lời chủ radar. Đổi xong có hiệu lực ngay, không cần đưa mã lên lại.

| Lệnh | Việc |
|---|---|
| `/start`, `/stats` | Số tin, hạn mức AI đã dùng, nguồn đang lỗi |
| `/web` | Địa chỉ web |
| `/bantin` | Bản tin 24 giờ qua. Bot cũng tự gửi mỗi ngày lúc 7:00 |
| `/theodoi claude code` | Báo ngay mọi tin mới có từ khóa trong tiêu đề, không xét điểm |
| `/chan crypto` | Ẩn mọi tin có từ khóa trong tiêu đề, cả trên web lẫn thông báo |
| `/bo crypto`, `/tukhoa` | Bỏ một từ khóa; xem các từ khóa |
| `/sothich` | Radar học được gì từ 👍 👎 |
| `/caidat` | Link đăng nhập trang Cài đặt, dùng một lần trong 10 phút |

- **Cài đặt** (`/cai-dat`) chỉnh được từ khóa, ngưỡng báo, giờ gửi bản tin, việc học từ đánh giá, bật tắt nguồn và thêm nguồn RSS hoặc kênh Telegram công khai. Phiên đăng nhập kéo dài 30 ngày; bấm Đăng xuất là thoát ở mọi trình duyệt.
- **Từ khóa** khớp nguyên từ, có phân biệt dấu, so với cả tiêu đề gốc lẫn tiêu đề tiếng Việt.
- **Học từ đánh giá:** từ 3 lần nghiêng về một phía cho cùng một nguồn hoặc cùng một tên trong tiêu đề, radar cộng hoặc trừ tối đa 2 điểm cho tin tương tự. Tin 5/5 và lỗ hổng CISA KEV không bao giờ bị trừ.
- Những gì chỉnh ở đây nằm trong cơ sở dữ liệu và được ưu tiên hơn `config.yaml`, `sources.yaml`.

## RSS, API và MCP

Mở cho mọi người, chỉ đọc, không cần khóa.

- **RSS:** `/rss.xml`, thêm bộ lọc như trên danh sách, ví dụ `/rss.xml?cat=security` hoặc `/rss.xml?view=hot`.
- **API:** `/api/stories` nhận `cat`, `view`, `q`, `day`, `source`, `sort` và `page`. Từng tin ở `/api/stories/<số>`.
- **MCP** cho trợ lý AI: `/mcp` (Streamable HTTP) với ba công cụ `search_news`, `get_story` và `get_highlights`. Ví dụ: `claude mcp add --transport http news-radar https://tinradar.pages.dev/mcp`

## Chỉnh trong file

| Muốn đổi | Sửa |
|---|---|
| Ngưỡng báo, từ khóa, giờ bản tin, bật tắt nguồn | Trang Cài đặt |
| Ngưỡng mặc định | `thresholds` trong `config.yaml` (tăng để bớt tin) |
| Thời gian giữ tin | `retention_days` trong `config.yaml` |
| Danh sách nguồn có sẵn | `sources.yaml` |
| Bỏ hoặc chỉ nhận bài theo từ trong tiêu đề của một nguồn | `block` hoặc `only` của nguồn đó trong `sources.yaml` |
| Cổng web | `web.port` trong `config.yaml` |
| Dịch vụ AI, model và hạn mức ngày | `ai.providers` trong `config.yaml`. Dịch vụ nào có API kiểu OpenAI cũng dùng được |

Sửa file xong thì chạy `bash deploy/deploy.sh`.

## Máy chủ

Radar nằm ở `/opt/news-radar` trên một máy Oracle Cloud, chạy bằng dịch vụ systemd `news-radar`, tự bật lại khi lỗi hoặc khi máy khởi động lại. Các lệnh dưới dùng tên SSH `radar-oracle`.

**Đừng chạy `npm start` trên máy cá nhân khi máy chủ đang chạy.** Tin sẽ báo trùng.

| Việc | Lệnh |
|---|---|
| Đưa mã, `config.yaml` hoặc `sources.yaml` mới lên | `bash deploy/deploy.sh` (Git Bash) |
| Xem nhật ký | `ssh radar-oracle "sudo journalctl -u news-radar -n 50"` |
| Xem còn chạy không | `ssh radar-oracle "systemctl status news-radar"` |

Lệnh đưa lên dựng ứng dụng web trên máy bạn, gửi file đi và khởi động lại dịch vụ. Nó không đụng tới `.env` và dữ liệu trên máy chủ.

**Địa chỉ web** cố định và miễn phí. `tinradar.pages.dev` ([cloudflare/pages/](cloudflare/pages/)) chuyển yêu cầu cho Worker `tin` ([cloudflare/](cloudflare/)), Worker rồi chuyển qua đường hầm `news-radar-tunnel` tới cổng 4600. Máy chủ không mở cổng nào ra Internet.

- Khóa đường hầm nằm trong `/opt/news-radar/tunnel.env`, chỉ có trên máy chủ. Dựng lại máy thì lấy khóa mới bằng `npx cf tunnels token get <ID đường hầm>`.
- Sửa Worker thì chạy trong thư mục `cloudflare`: `npm install` một lần, rồi `npm run deploy`.
- Sửa file trong `cloudflare/pages/site` thì chạy trong thư mục `cloudflare`: `npx wrangler pages deploy pages/site --project-name tinradar --branch main` (lần đầu chạy `npx wrangler login`).
- Mỗi trang mở ra tính 2 lượt (Pages và Worker) vào hạn mức 100.000 lượt mỗi ngày. Trang gốc `/` và `robots.txt` là file tĩnh nên không tốn lượt: `/` chỉ chuyển người đọc sang `/tin`, còn bot dừng ở đó. Vì vậy link trong web luôn trỏ tới `/tin`, đừng trỏ về `/`. `_worker.js` chặn bot ở các trang còn lại, trừ `/rss.xml`, `/api/stories` và `/mcp`.
- Đổi tên miền riêng thì gắn vào Worker trên trang Cloudflare và sửa `WEB_URL` trong `.env` trên máy chủ. Bot sẽ báo địa chỉ mới.
- Phần nối Worker với đường hầm (Workers VPC) đang là bản thử nghiệm miễn phí của Cloudflare.

## Chi phí

**0 đồng.** Kiểm tra ngày 22/12/2026.

- **Oracle:** một máy và một ổ đĩa, nằm trong mức Always Free. Dùng quá mức đó có thể bị tính tiền, nên đừng tăng cấu hình, đừng tạo thêm máy, ổ đĩa hay bản sao lưu ổ đĩa.
- **Cloudflare:** gói Free. Hết 100.000 lượt thì web hiện trang tạm nghỉ (`404.html`) tới 7 giờ sáng, không tính tiền. Đừng bật Workers Paid.
- **Gemini và Groq:** hạng miễn phí, chưa bật thanh toán. Đừng thêm thẻ. `config.yaml` còn chặn cứng số lượt và token mỗi ngày.

## Sao lưu và khôi phục

Mỗi ngày lúc 10:17 (giờ Việt Nam) radar chép cơ sở dữ liệu vào `data/backups` và giữ 7 bản. Lúc 10:40 bản mới nhất được đưa vào thư mục `NewsRadar` trên Google Drive, ở đó giữ 14 bản. Lỗi thì bot báo. Chạy ngay: `ssh radar-oracle "sudo systemctl start news-radar-backup"`.

Khôi phục (thay ngày cho đúng bản cần lấy):

```bash
ssh radar-oracle
sudo systemctl stop news-radar
cd /opt/news-radar
sudo -u radar /opt/rclone/rclone --config drive/rclone.conf copy gdrive:NewsRadar/radar-2026-12-21.db /tmp/khoi-phuc
sudo mv data/radar.db data/radar.db.cu
sudo rm -f data/radar.db-wal data/radar.db-shm
sudo install -o radar -g radar -m 600 /tmp/khoi-phuc/radar-2026-12-21.db data/radar.db
sudo systemctl start news-radar
```

File `.env` và `tunnel.env` không nằm trong bản sao lưu. Hãy giữ bản `.env` trên máy cá nhân.

## Phát triển

- `npm run check` chạy kiểm tra kiểu và toàn bộ test. Test không gọi mạng thật.
- Phần máy chủ là TypeScript do Node.js chạy thẳng, không cần bước dựng.
- Giao diện web là ứng dụng React trong thư mục `web/`. `npm run build` dựng nó vào `dist/web`; `npm test` và `deploy/deploy.sh` tự chạy bước này. Chạy `npm start` mà chưa dựng thì web không có giao diện.
- Cách dựng một dashboard tương tự cho dự án khác: [docs/khuon-dashboard.md](docs/khuon-dashboard.md).

Dùng Node.js 24, TypeScript, SQLite (better-sqlite3), Hono, grammY, croner và zod ở máy chủ; React 19, Vite, Tailwind CSS 4, Motion và lucide ở trình duyệt; Vitest để test. Một số thành phần giao diện trong `web/components` và `web/lib` chép từ beUI theo giấy phép MIT ([web/components/LICENSE-beui.txt](web/components/LICENSE-beui.txt)).

## Bố cục mã

| Đường dẫn | Chứa gì |
|---|---|
| [src/main.ts](src/main.ts) | Khởi động: cấu hình, bot, web, lịch chạy |
| [src/cycle.ts](src/cycle.ts) | Một vòng và các bước của nó |
| [src/collect.ts](src/collect.ts), [src/fetchers.ts](src/fetchers.ts), [src/http.ts](src/http.ts) | Đọc nguồn, mỗi loại nguồn một bộ đọc, yêu cầu mạng có chặn |
| [src/stories.ts](src/stories.ts), [src/twins.ts](src/twins.ts) | Lưu bài, gộp các bài cùng sự kiện |
| [src/ai.ts](src/ai.ts) | Dịch, chấm điểm, kiểm dữ kiện, hạn mức ngày |
| [src/score.ts](src/score.ts), [src/taste.ts](src/taste.ts), [src/keywords.ts](src/keywords.ts) | Tin nào được báo: điểm, đánh giá, từ khóa |
| [src/notify.ts](src/notify.ts), [src/telegram.ts](src/telegram.ts), [src/briefing.ts](src/briefing.ts), [src/commands.ts](src/commands.ts) | Telegram: thông báo, bản tin, lệnh |
| [src/discuss.ts](src/discuss.ts), [src/keypoints.ts](src/keypoints.ts) | Thảo luận trên Hacker News, ý chính của bài |
| [src/db.ts](src/db.ts), [src/search.ts](src/search.ts), [src/backup.ts](src/backup.ts) | Cơ sở dữ liệu, tìm kiếm, bản sao hằng ngày |
| [src/tuning.ts](src/tuning.ts), [src/owner.ts](src/owner.ts), [src/visitors.ts](src/visitors.ts) | Thay đổi của chủ radar, đăng nhập, dấu của người đọc |
| [src/web/](src/web/) | Máy chủ web: trang, bộ lọc, Cài đặt, RSS, API, MCP |
| [web/](web/) | Ứng dụng React: trang trong `web/app`, thành phần trong `web/components` |
| [cloudflare/](cloudflare/) | Trang Pages và Worker đứng trước máy chủ |
| [deploy/](deploy/) | Lệnh đưa lên, các unit systemd, lệnh sao lưu |
| [test/](test/) | Test, mỗi module một file |
| [config.yaml](config.yaml), [sources.yaml](sources.yaml) | Ngưỡng, dịch vụ AI, danh sách nguồn |
