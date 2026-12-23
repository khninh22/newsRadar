# News Radar giai đoạn 2: web

**Mục tiêu:** xem, lọc, tìm mọi tin trên trình duyệt ở `http://localhost:4600`, chạy chung tiến trình với radar.

**Thiết kế:** [spec](../specs/2026-12-20-news-radar-design.md) mục 11 và 12. Giao diện theo gợi ý của skill ui-ux-pro-max: ứng dụng ba khung (mục, danh sách, chi tiết), tối giản, tương phản cao, phông Be Vietnam Pro.

## Quyết định

- Web dùng chung kết nối cơ sở dữ liệu với radar, vì radar giữ khóa độc quyền trên file.
- Hono render HTML từ máy chủ. Mọi trang dùng được khi không có JavaScript; `app.js` chỉ đổi khung chi tiết không tải lại trang và thêm phím tắt.
- Trạng thái nằm trong URL: `cat`, `source`, `time` (`day`, `week`), `q`, `expired`, `page`.
- Tìm kiếm: bảng FTS5 `story_search`, chữ đã bỏ dấu, cập nhật bằng trigger.
- Tin sắp theo ngày đăng sớm nhất của câu chuyện.
- Chỉ nghe ở `127.0.0.1`, từ chối Host lạ, CSP chỉ cho phép tài nguyên của chính trang.
- Link "Xem trên Radar" trong Telegram dời sang giai đoạn 3: lúc này link không mở được trên điện thoại.

## File

| File | Nhiệm vụ |
|---|---|
| `src/search.ts` | Bỏ dấu, tạo bảng tìm kiếm và trigger, đổi từ khóa thành truy vấn FTS |
| `src/web/queries.ts` | Đọc bộ lọc, danh sách, chi tiết, tin liên quan, tình trạng |
| `src/web/views.ts` | HTML |
| `src/web/server.ts` | Đường dẫn, tài nguyên tĩnh, header an toàn, mở cổng |
| `src/web/style.css`, `src/web/app.js` | Giao diện và phần nâng cao |

## Việc

- [x] Tìm kiếm không dấu, có test
- [x] Truy vấn danh sách, chi tiết, liên quan, có test
- [x] Trang và máy chủ, có test
- [x] Gắn vào `main.ts`, cấu hình `web.port`
- [x] Đo tốc độ với 20.000 tin (dưới 1 giây)
- [x] Xem ảnh chụp ở 375, 768, 1440 px, sáng và tối
