# News Radar

Gom tin lỗ hổng, AI, công nghệ và ưu đãi từ 40 luồng tin, tóm tắt sang tiếng Việt và báo tin đáng chú ý về Telegram của bạn.

Trang web chứa mọi tin, có lọc và tìm kiếm. Xem [thiết kế](docs/superpowers/specs/2026-12-20-news-radar-design.md), kế hoạch [giai đoạn 1](docs/superpowers/plans/2026-12-20-news-radar-phase-1.md) và [giai đoạn 2](docs/superpowers/plans/2026-12-21-news-radar-phase-2.md).

## Cài đặt

Cần Node.js 24 trở lên.

1. Cài thư viện: `npm install`
2. Chạy thử, không cần khóa nào: `npm run dry-run`. Lệnh này lấy tin thật một lượt rồi in tình trạng từng nguồn, không gửi và không lưu gì.
3. Chép `.env.example` thành `.env`.
4. Tạo bot: nhắn `/newbot` cho [@BotFather](https://t.me/BotFather), chép token vào `TELEGRAM_BOT_TOKEN`.
5. Tạo khóa miễn phí tại [console.groq.com](https://console.groq.com), chép vào `GROQ_API_KEY`. Khóa Gemini không bắt buộc.
6. Chạy `npm start`, nhắn `/start` cho bot để lấy ID chat, điền vào `TELEGRAM_CHAT_ID`, rồi chạy `npm start` lần nữa.

Xem trang Limits trong tài khoản Groq và sửa hạn mức trong `config.yaml` cho khớp.

## Sử dụng

- **Mở web:** <https://tinradar.pages.dev>. Không cần đăng nhập, ai có link cũng xem được. Trình duyệt phải bật JavaScript.
- Trang **Tổng quan** (`/tong-quan`) cho xem số tin 24 giờ, biểu đồ 14 ngày, tin nổi bật và tình trạng nguồn.
- `Ctrl K` mở bảng đi nhanh tới trang, mục, nguồn hoặc đổi màu nền. Nhắn `/web` cho bot nếu quên địa chỉ.
- Tin đã lưu và đã đọc là riêng của từng trình duyệt, mất khi xóa cookie hoặc không mở web quá 90 ngày. Điện thoại và máy tính có danh sách riêng.
- Các bộ lọc cộng dồn: mục, ngày, lọc nhanh và nguồn. Số bên cạnh là số tin sẽ hiện nếu bấm vào. Bấm lại để bỏ. Ô tìm kiếm luôn tìm trong mọi tin.
- Dải lịch trên danh sách cho xem từng ngày: bấm một ngày để lọc, bấm lại để bỏ. Số nhỏ là số tin của ngày đó.
- Bấm dấu trang để lưu một tin: tin đã lưu không bị xóa sau 90 ngày. Tin đã mở sẽ mờ đi.
- Lá cờ dưới giờ đăng nghĩa là AI chấm tin quan trọng 4/5, cờ đỏ là 5/5.
- Tin AI chấm 1/5 hoặc 2/5 (bài ý kiến, chuyện bên lề) không hiện trong danh sách. Bật công tắc **Tin nhỏ** để xem cả chúng. Tìm kiếm và mục Đã lưu luôn hiện mọi tin.
- Nhiều nguồn đưa cùng một sự kiện thì radar gộp thành một tin, phần "Nguồn đưa tin" liệt kê từng bài.
- Trang đang mở tự xem có tin mới mỗi 5 phút và hiện nút để tải.
- Phím tắt trên màn hình rộng: `/` tìm kiếm, `j` và `k` chuyển tin, `s` lưu, `Esc` đóng tin.
- Lần chạy đầu chỉ lưu tin cũ, **không báo gì**. Từ đó trở đi có tin mới đáng chú ý là báo ngay.
- Radar chạy 24/24 trên máy chủ Oracle (mục dưới). **Đừng chạy `npm start` trên máy cá nhân cùng lúc**, tin sẽ báo trùng.
- Nhắn `/stats` cho bot để xem số tin, hạn mức AI đã dùng và nguồn đang lỗi.
- Mục **Đang nóng** xếp tin 3 ngày qua theo số nguồn cùng đưa, rồi tới số điểm trên Hacker News (từ 100 điểm trở lên thì một nguồn cũng tính).
- Tin nào được bàn trên Hacker News thì có phần **Cộng đồng nói gì** với link thảo luận. Từ 30 bình luận trở lên, AI tóm tắt vài bình luận đầu, tối đa 12 tin mỗi ngày.

## Chỉnh qua bot và trang Cài đặt

Bot chỉ trả lời chủ radar. Đổi xong có hiệu lực ngay, không cần đưa mã lên lại.

| Lệnh | Việc |
|---|---|
| `/bantin` | Bản tin 24 giờ qua. Bot cũng tự gửi mỗi ngày lúc 7:00 |
| `/theodoi claude code` | Báo ngay mọi tin mới có từ khóa trong tiêu đề, không xét điểm |
| `/chan crypto` | Ẩn mọi tin có từ khóa trong tiêu đề, cả trên web lẫn thông báo |
| `/bo crypto`, `/tukhoa` | Bỏ một từ khóa, xem các từ khóa |
| `/sothich` | Xem radar học được gì từ 👍 👎 |
| `/caidat` | Link đăng nhập trang Cài đặt, dùng một lần trong 10 phút |

- Trang **Cài đặt** (`/cai-dat`) chỉnh được từ khóa, ngưỡng báo, giờ gửi bản tin, việc học từ đánh giá, bật tắt nguồn và thêm nguồn RSS, kênh Telegram công khai hoặc subreddit (xem Reddit bên dưới). Phiên đăng nhập kéo dài 30 ngày; bấm Đăng xuất là thoát ở mọi trình duyệt.
- Từ khóa khớp nguyên từ, có phân biệt dấu, so với cả tiêu đề gốc lẫn tiêu đề tiếng Việt.
- Bấm 👍 hoặc 👎 dưới tin: từ 3 lần nghiêng về một phía cho cùng một nguồn hoặc cùng một tên trong tiêu đề, radar cộng hoặc trừ tối đa 2 điểm cho tin tương tự. Tin mức 5/5 và lỗ hổng CISA KEV không bao giờ bị trừ.
- Những gì chỉnh ở đây nằm trong cơ sở dữ liệu và được ưu tiên hơn `config.yaml`, `sources.yaml`.

### Reddit

Đang tạm tắt, chờ Reddit duyệt. Reddit chặn chương trình không đăng nhập, nên radar chỉ đọc qua API chính thức bằng khóa của chủ radar. Tính tới tháng 12/2026, tài khoản thường không tự tạo được khóa mới, phải gửi đơn xin quyền và Reddit ưu tiên công cụ quản trị subreddit.

Khi được duyệt:

1. Làm thêm phần tự xóa bài đã bị gỡ trên Reddit, vì đơn đã hứa và radar chưa có.
2. Tạo ứng dụng loại `script` tại https://www.reddit.com/prefs/apps, điền `REDDIT_CLIENT_ID` và `REDDIT_CLIENT_SECRET` vào `.env` trên máy chủ rồi khởi động lại radar.
3. Vào **Cài đặt**, dán địa chỉ như `https://www.reddit.com/r/selfhosted`. Radar lấy bài từ 50 điểm trở lên trong ngày.

Chưa có khóa thì mọi phần khác vẫn chạy bình thường.

## Dùng tin ở nơi khác

Mở cho mọi người, chỉ đọc, không cần khóa. Mỗi lần gọi cũng tính 2 lượt Cloudflare.

- **RSS:** `/rss.xml`, thêm bộ lọc như trên danh sách, ví dụ `/rss.xml?cat=security` hoặc `/rss.xml?view=hot`.
- **API:** `/api/stories` nhận cùng bộ lọc (`cat`, `view`, `q`, `day`, `source`, `sort`, `page`), từng tin ở `/api/stories/<số>`.
- **MCP** cho trợ lý AI: `/mcp` (Streamable HTTP) với ba công cụ `search_news`, `get_story`, `get_highlights`. Ví dụ: `claude mcp add --transport http news-radar https://tinradar.pages.dev/mcp`.

## Máy chủ

Radar nằm ở `/opt/news-radar`, chạy bằng dịch vụ `news-radar`, tự bật lại khi lỗi hoặc khi máy khởi động lại. Các lệnh dưới dùng tên SSH `radar-oracle`.

| Việc | Lệnh |
|---|---|
| Đưa mã, `config.yaml` hoặc `sources.yaml` mới lên | `bash deploy/deploy.sh` (Git Bash) |
| Xem nhật ký | `ssh radar-oracle "sudo journalctl -u news-radar -n 50"` |
| Xem còn chạy không | `ssh radar-oracle "systemctl status news-radar"` |

Lệnh đưa lên không đụng tới `.env` và dữ liệu trên máy chủ.

**Địa chỉ web** cố định và miễn phí: `tinradar.pages.dev` ([cloudflare/pages/](cloudflare/pages/)) chuyển yêu cầu cho Worker `tin` trong [cloudflare/](cloudflare/), Worker rồi chuyển qua đường hầm `news-radar-tunnel` tới cổng 4600. Máy chủ không mở cổng nào ra Internet.

- Khóa đường hầm nằm trong `/opt/news-radar/tunnel.env`, chỉ có trên máy chủ. Dựng lại máy thì lấy khóa mới bằng `npx cf tunnels token get <ID đường hầm>`.
- Sửa Worker thì chạy trong thư mục `cloudflare`: `npm install` một lần, rồi `npm run deploy`.
- Sửa file trong `cloudflare/pages/site` thì chạy trong thư mục `cloudflare`: `npx wrangler pages deploy pages/site --project-name tinradar --branch main` (lần đầu chạy `npx wrangler login`).
- Mỗi trang mở ra tính 2 lượt (Pages và Worker) vào hạn mức 100.000 lượt/ngày của Cloudflare. Trang gốc `/` và `robots.txt` là file tĩnh nên không tốn lượt: `/` chỉ chuyển người đọc sang `/tin`, còn bot dừng ở đó. Vì vậy link trong web luôn trỏ tới `/tin`, đừng trỏ về `/`. `_worker.js` chặn bot ở các trang còn lại, trừ `/rss.xml`, `/api/stories` và `/mcp`.
- Đổi tên miền riêng thì gắn vào Worker trên trang Cloudflare và sửa `WEB_URL` trong `.env` trên máy chủ. Bot sẽ báo địa chỉ mới.
- Phần nối Worker với đường hầm (Workers VPC) đang là bản thử nghiệm miễn phí của Cloudflare. Gói miễn phí cho 100.000 lượt mỗi ngày.

**Chi phí: 0 đồng.** Kiểm tra ngày 22/12/2026:

- Oracle: tài khoản là **Pay As You Go**, có gắn thẻ, nên dùng quá mức miễn phí là bị tính tiền. Hiện có một máy (A1, 2 OCPU, 12 GB RAM) và một ổ 200 GB ở Singapore, vừa đúng mức Always Free; tháng 12/2026 là 0.00 SGD, chưa có hóa đơn nào. Đừng tăng cấu hình, đừng tạo thêm máy, ổ đĩa hay bản sao lưu ổ đĩa.
- Cloudflare: gói Free, không có gói trả phí nào. Hết 100.000 lượt thì web hiện trang tạm nghỉ (`404.html`) tới 7 giờ sáng, không tính tiền. Đừng bật Workers Paid.
- Gemini: khóa ở hạng Free tier, chưa bật thanh toán. Groq: gói Free (0 đồng), chưa nâng cấp; mục Usage có ghi số tiền nhưng chỉ là giả định, không bị thu. Đừng thêm thẻ hay liên kết thanh toán. `config.yaml` còn chặn cứng số lượt và token mỗi ngày.

**Sao lưu:** mỗi ngày lúc 10:40 sáng giờ Việt Nam, bản sao được đưa vào thư mục `NewsRadar` trên Google Drive, giữ 14 bản. Lỗi thì bot báo. Chạy ngay: `ssh radar-oracle "sudo systemctl start news-radar-backup"`.

**Khôi phục** (thay ngày cho đúng bản cần lấy):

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

## Điều chỉnh

| Muốn | Sửa |
|---|---|
| Ngưỡng báo, từ khóa, giờ bản tin, bật tắt nguồn | Trang Cài đặt (mục trên) |
| Ngưỡng mặc định | `thresholds` trong `config.yaml` (tăng để bớt tin) |
| Danh sách nguồn có sẵn | `sources.yaml` |
| Chặn bài theo từ khóa | `block` của nguồn đó trong `sources.yaml` |
| Chỉ nhận bài có từ khóa | `only` của nguồn đó trong `sources.yaml` |
| Đổi cổng web | `web.port` trong `config.yaml` |
| Đổi model AI | `ai.providers` trong `config.yaml` |

Sửa xong thì chạy `bash deploy/deploy.sh`.

## Phát triển

`npm run check` chạy kiểm tra kiểu và toàn bộ test. Test không gọi mạng thật. Dữ liệu nằm ở `data/radar.db`.

Giao diện web là ứng dụng React trong thư mục `web/`. `npm run build` dựng nó vào `dist/web`; `npm test` và `deploy/deploy.sh` tự chạy bước này. Chạy `npm start` mà chưa dựng thì web không có giao diện. Cách dựng một dashboard tương tự cho dự án khác: [docs/khuon-dashboard.md](docs/khuon-dashboard.md).
