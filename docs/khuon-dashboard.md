# Khuôn dashboard

Cách dựng một trang dashboard sạch kiểu PaceUI, rút ra từ giao diện News Radar. Dùng lại cho dự án sau: chép các phần dưới, đổi màu nhấn và nội dung, giữ nguyên kích thước và quy tắc.

Mã mẫu đang chạy nằm trong [web/](../web/) và [src/web/](../src/web/).

## 1. Bộ công cụ

| Việc | Dùng | Ghi chú |
|---|---|---|
| Giao diện | React 19 | |
| Đóng gói | Vite 8 | Ra ba loại file phẳng: `app.js`, `app.css`, font |
| CSS | Tailwind v4 qua `@tailwindcss/vite` | Không cần file cấu hình, token khai trong CSS |
| Chuyển động | `motion` (import từ `motion/react`) | |
| Biểu tượng | `lucide-react` | 16px trong menu và nút |
| Tiện ích | `clsx`, `tailwind-merge`, `@floating-ui/dom` | |
| Chữ | `@fontsource/be-vietnam-pro` | Tự chứa, không gọi Google Fonts. Dự án không cần tiếng Việt có thể dùng DM Sans |

Tất cả là `devDependencies`: máy chủ chỉ nhận file đã dựng, không cài React.

```bash
npm i -D vite @vitejs/plugin-react react react-dom @types/react @types/react-dom \
  tailwindcss @tailwindcss/vite motion lucide-react clsx tailwind-merge @floating-ui/dom
```

Chép nguyên [vite.config.ts](../vite.config.ts) và [web/tsconfig.json](../web/tsconfig.json). Nếu dự án có Vitest thì thêm [vitest.config.ts](../vitest.config.ts) riêng, nếu không Vitest sẽ đọc cấu hình Vite và không tìm thấy test.

## 2. Lấy thành phần ở đâu

Chỉ chép mã từ nơi có giấy phép rõ. Đã kiểm tra tháng 12/2026:

| Thư viện | Giấy phép | Đã dùng |
|---|---|---|
| [beUI](https://beui.dev) | MIT | Tabs, bảng lệnh Ctrl K, toast xếp chồng, nút lưu, nút chép, số chạy, công tắc, ngăn kéo, tooltip, biểu đồ cột, thanh trạng thái |
| [BoardUI](https://boardui.com), [uiarc](https://uiarc.dev), [evilcharts](https://evilcharts.com), [affectUI](https://affectui.com), [bencho](https://bencho.dev) | MIT | Chưa chép mã, chỉ tham khảo |
| [PaceUI](https://paceui.com) | Không ghi giấy phép | **Không chép mã.** Chỉ học bố cục, kích thước và nhịp chuyển động |
| [transitions.dev](https://transitions.dev) | Không rõ | Không dùng |
| [kobra](https://kobra.systems) | Phần lớn trả tiền | Không dùng |

Lấy một thành phần beUI: tải `https://beui.dev/r/<tên>.json`, chép các file trong đó vào `web/components/` và `web/lib/`, giữ [LICENSE-beui.txt](../web/components/LICENSE-beui.txt) bên cạnh. Chữ tiếng Anh trong thành phần được dịch một chỗ ở `MESSAGES` trong [web/lib/text.ts](../web/lib/text.ts).

## 3. Màu

Một nền liền, thẻ tách bằng viền mảnh, không đổ bóng. Xám trung tính, không ám xanh. **Một** màu nhấn. Toàn bộ nằm ở `:root` và `.dark` trong [web/app.css](../web/app.css).

| Token | Sáng | Tối | Dùng cho |
|---|---|---|---|
| `--ground` | `#ffffff` | `#09090b` | Nền trang, thanh bên, thanh trên |
| `--background` | `#ffffff` | `#111113` | Nền thẻ |
| `--card` | `#f4f4f5` | `#1c1c1f` | Nền phụ: mục đang chọn, hover, ô biểu tượng |
| `--foreground` | `#18181b` | `#f4f4f5` | Chữ chính |
| `--muted-foreground` | `#6b6b74` | `#a1a1aa` | Chữ phụ |
| `--border` | `#e7e7ea` | `#232327` | Mọi đường kẻ |
| `--border-strong` | `#d6d6db` | `#34343a` | Viền khi hover |
| `--primary`, `--accent` | `#2563eb` | `#3b82f6` | Màu nhấn duy nhất |
| `--accent-soft` | `#b6cdfa` | `#1f3a6b` | Chuỗi phụ trong biểu đồ, cùng tông màu nhấn |
| `--success` | `#16a34a` | `#22c55e` | Ổn, tăng |
| `--danger` | `#dc2626` | `#f87171` | Lỗi, nguy hiểm |
| `--warning` | `#b45309` | `#f59e0b` | Chạm trần |

Quy tắc:

- Đổi thương hiệu thì chỉ đổi `--primary`, `--accent`, `--accent-soft`. Tránh tím.
- Đỏ, xanh lá, vàng chỉ để báo trạng thái, không dùng làm "màu thứ hai".
- Biểu đồ hai chuỗi: đậm và nhạt của cùng màu nhấn. Không ghép màu nhấn với xám.
- Chữ đạt 4,5:1 trên nền ở cả hai chế độ.
- Nền tối là lựa chọn riêng, không phải đảo màu: nền gần đen, thẻ sáng hơn nền một bậc.

## 4. Kích thước

| Thứ | Giá trị |
|---|---|
| Chữ thân | 14px. Menu, nút, nhãn: 13px. Chú thích: 12px. Nhãn nhóm: 11px |
| Tiêu đề trang | 18px, đậm 600 |
| Tiêu đề thẻ | 15px, đậm 600 |
| Số lớn trong thẻ | 28px, đậm 600, `tabular-nums` |
| Thanh bên | Rộng 224px, viền phải. Mỗi mục cao 32px, bo 6px |
| Thanh trên | Cao 56px, viền dưới. Ô tìm kiếm cao 34px, rộng tối đa 288px |
| Nút | Cao 34px (44px trên màn cảm ứng), bo 8px |
| Thẻ | Bo 12px, viền 1px, đệm 20px (16px trên điện thoại) |
| Khoảng cách giữa thẻ | 16px (12px trên điện thoại) |
| Lề nội dung | 24px (16px trên điện thoại), rộng tối đa 1344px |

## 5. Bố cục

```
┌──────────┬───────────────────────────────────────────────┐
│ Logo     │ [Tìm kiếm]                    Đi nhanh  ☀     │ 56px
│──────────│───────────────────────────────────────────────│
│ Trang    │ Tiêu đề trang                 dòng tóm tắt    │
│ Trang    │ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐           │ 4 thẻ số
│ Trang    │ └──────┘ └──────┘ └──────┘ └──────┘           │
│          │ ┌────────────────────┐ ┌─────────┐            │ biểu đồ 2/3
│ Lọc nhanh│ │                    │ │         │            │ + thẻ phụ 1/3
│ Bộ lọc 12│ └────────────────────┘ └─────────┘            │
│ Bộ lọc  3│ ┌────────┐ ┌────────┐ ┌─────────┐             │ 3 thẻ danh sách
│──────────│ └────────┘ └────────┘ └─────────┘             │
│ Màu nền  │                                               │
└──────────┴───────────────────────────────────────────────┘
  224px
```

- Thanh bên và thanh trên nằm trên cùng nền với nội dung, chỉ ngăn bằng một đường kẻ.
- Hàng thẻ số: 4 cột từ 1280px, 2 cột bên dưới.
- Mỗi thẻ số có nhãn, ô biểu tượng góc phải, số lớn, một dòng so với kỳ trước.
- Thẻ biểu đồ có số tổng ở góc phải tiêu đề.
- Hai thẻ cùng hàng cao bằng nhau. Thẻ ít nội dung thì giãn đều các dòng, không để nửa dưới trống.
- Dưới 1024px: thanh bên thành ngăn kéo mở từ nút menu, mọi lưới về một cột.
- Lưới nào cũng thêm `*:min-w-0`, nếu không biểu đồ sẽ đẩy trang tràn ngang trên điện thoại.

Mẫu: [shell.tsx](../web/app/shell.tsx) (khung), [overview.tsx](../web/app/overview.tsx) (trang tổng quan), [parts.tsx](../web/app/parts.tsx) (nút, thẻ, liên kết).

## 6. Chuyển động

Không gì tự chuyển động, mọi thứ chỉ đáp lại người dùng. Khi hệ điều hành bật giảm chuyển động, `MotionConfig reducedMotion="user"` bỏ trượt và co giãn, chỉ giữ mờ dần.

| Chỗ | Cách làm |
|---|---|
| Nút | Hover nhấc 1,5px, bấm co còn 95%, lò xo `SPRING_PRESS` (500 / 30 / 0,6) |
| Mục đang chọn (menu, tab, ngày, chế độ màu) | Một nền trượt từ chỗ cũ sang chỗ mới bằng `layoutId`, lò xo `SPRING_LAYOUT` (360 / 32 / 0,6) |
| Thẻ lúc mở trang | Mờ dần và trượt lên 12px, 0,45s, mỗi thẻ trễ 0,05s |
| Thẻ số | Hover nhấc 2px, viền đậm lên, hiện bóng nhẹ |
| Số | Chạy từ số cũ tới số mới |
| Thanh tiến độ | Dài ra từ 0 trong 0,7s |
| Biểu tượng trong nút | Mũi tên trượt 2px theo hướng của nó khi hover |
| Đổi chế độ màu | Vòng tròn mở ra từ chỗ vừa bấm (View Transitions) |
| Tải trang | Thanh mảnh trên đỉnh, chỉ hiện nếu chờ quá 0,15s |

Đường cong chung: `cubic-bezier(0.16, 1, 0.3, 1)`. Màu và viền đổi trong 0,2s. Các lò xo nằm trong [web/lib/ease.ts](../web/lib/ease.ts).

## 7. Dữ liệu và bảo mật

Máy chủ không dựng HTML từng trang. Mỗi địa chỉ trả về **dữ liệu của trang**:

- Trình duyệt hỏi bình thường: nhận một khung HTML, dữ liệu nằm sẵn trong `<script id="page" type="application/json">`, nên lần mở đầu không phải gọi thêm.
- Ứng dụng hỏi với `accept: application/json`: nhận đúng dữ liệu đó, kèm `cache-control: no-store` và `vary: accept`.
- Kiểu dữ liệu `PageData` trong [src/web/page.ts](../src/web/page.ts) dùng chung cho máy chủ và trình duyệt.

Phía trình duyệt, [web/lib/store.ts](../web/lib/store.ts) có năm hàm:

| Hàm | Việc |
|---|---|
| `go(href)` | Tải một địa chỉ, giữ trang cũ tới khi trang mới về |
| `send(path, fields)` | Gửi form, nhận lại dữ liệu của trang đang đứng |
| `patch(change)` | Đổi màn hình ngay, trước khi máy chủ trả lời |
| `peek(href)` | Hỏi thầm, không đổi màn hình |
| `useStore()` | Đọc dữ liệu trong thành phần |

Mỗi câu trả lời mang `version`. Khác với bản đang chạy thì tải lại cả trang, nên tab mở sẵn không dùng mã cũ với dữ liệu mới.

Chính sách bảo mật nội dung giữ chặt: `script-src 'self'`, `style-src 'self' 'nonce-…'`, không ảnh hay font ngoài. Nonce đưa vào `<meta name="csp-nonce">` rồi truyền cho `MotionConfig nonce`.

## 8. Biểu đồ

- Chọn dạng trước, màu sau. Một số liệu thì dùng thẻ số, không vẽ biểu đồ.
- Một trục. Không bao giờ hai trục.
- Hai chuỗi trở lên thì có chú giải. Luôn có tooltip khi hover và bảng dữ liệu ẩn cho trình đọc màn hình.
- Cột bo đầu 4px, lưới và trục mờ.
- Nhiều mục cùng tên (ví dụ hai luồng của một trang) thì gắn số thứ tự vào `id`.

## 9. Kiểm tra trước khi đưa lên

1. `npm run typecheck` và `npm test` qua hết.
2. Mở ở 1440px và 390px: console không lỗi, không cuộn ngang.
3. Xem cả nền sáng lẫn nền tối.
4. Đi hết bằng bàn phím: Tab, Ctrl K, `/`, Esc.
5. Bật giảm chuyển động trong hệ điều hành: trang vẫn dùng được, không gì ẩn mất.
6. Chụp ảnh, đặt cạnh ảnh mẫu, so khoảng cách và màu bằng mắt.

## 10. Điều cần biết trước khi chọn khuôn này

- Trang cần JavaScript. Tắt JavaScript thì chỉ thấy một dòng nhắc bật lại.
- Có bước dựng (`npm run build`) trước khi chạy và trước khi đưa lên máy chủ.
- File script khoảng 215 kB sau khi nén.
