import type { Category } from '../../src/types.ts';
import { dayOf, moveDay, type Theme, type View } from '../../src/web/filter.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const NAMES: Record<Category, string> = { security: 'Lỗ hổng', ai: 'AI', tech: 'Công nghệ', deal: 'Ưu đãi' };
export const VIEW_NAMES: Record<View, string> = {
  hot: 'Đang nóng',
  important: 'Quan trọng',
  exploited: 'Đang bị khai thác',
  code: 'Có mã giảm giá',
  ending: 'Sắp hết hạn',
  alerted: 'Đã báo Telegram',
  saved: 'Đã lưu',
};
export const THEME_NAMES: Record<Theme, string> = { auto: 'Theo máy', light: 'Sáng', dark: 'Tối' };

const vn = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...options });
export const fullTime = vn({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Deal expiry is stored as the UTC midnight that ends its last day. */
export const lastDay = vn({ timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
export const clock = vn({ hour: '2-digit', minute: '2-digit' });
export const number = (value: number) => new Intl.NumberFormat('vi-VN').format(value);

const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const WEEKDAYS_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** The parts of a date such as 2026-12-21. */
export function dateParts(day: string) {
  const [, month, date] = day.split('-').map(Number) as [number, number, number];
  const weekday = new Date(day).getUTCDay();
  return { month, date, name: WEEKDAYS[weekday] ?? '', short: WEEKDAYS_SHORT[weekday] ?? '' };
}

export function dayName(day: string, now: number): { name: string; rest: string } {
  const { month, name } = dateParts(day);
  const today = dayOf(now);
  const near = day === today ? 'Hôm nay' : day === moveDay(today, -1) ? 'Hôm qua' : '';
  return { name: near || name, rest: `${near ? `${name}, ` : ''}tháng ${month}` };
}

export function ago(time: number, now: number): string {
  const gap = Math.max(0, now - time);
  if (gap < MINUTE) return 'vừa xong';
  if (gap < HOUR) return `${Math.floor(gap / MINUTE)} phút trước`;
  if (gap < DAY) return `${Math.floor(gap / HOUR)} giờ trước`;
  return `${Math.floor(gap / DAY)} ngày trước`;
}

export function timeLeft(expiresAt: number, now: number): string {
  if (expiresAt <= now) return 'đã hết hạn';
  const days = Math.floor((expiresAt - now) / DAY);
  return days < 1 ? 'hết hạn trong hôm nay' : `còn ${days} ngày`;
}

/** The last day has come: worth a warning color. */
export const endsSoon = (expiresAt: number, now: number) => expiresAt > now && expiresAt - now < DAY;

export const language = (text: string) => (/\p{Script=Han}/u.test(text) ? 'zh' : 'en');

/** Vietnamese for the texts built into the copied components. */
export const MESSAGES = {
  tabs: { scrollLeft: 'Cuộn sang trái', scrollRight: 'Cuộn sang phải' },
  drawer: { close: 'Đóng' },
  BookmarkButton: { save: 'Lưu', saved: 'Đã lưu', saveName: 'Lưu: {name}' },
  CopyButton: { copy: 'Chép link', copied: 'Đã chép' },
  animatedToastStack: { dismiss: 'Đóng thông báo', region: 'Thông báo' },
  commandPalette: {
    placeholder: 'Đi tới mục, nguồn, tin nổi bật…',
    empty: 'Không có gì khớp.',
    close: 'Đóng bảng lệnh',
    dialog: 'Bảng lệnh',
    list: 'Lệnh',
    results: 'Kết quả',
    navigate: 'Chọn',
    select: 'Mở',
    dismiss: 'Đóng',
    recent: 'Vừa dùng',
    clearRecent: 'Xóa',
  },
  statusBar: { label: 'Nguồn tin', tableCaption: 'Bảng {label}', period: 'Nguồn', status: 'Trạng thái', details: 'Chi tiết', legend: 'Chú giải', inspect: '{label}: xem từng nguồn', empty: 'Chưa có nguồn nào' },
  barChart: { label: 'Biểu đồ cột', inspect: '{label}: xem từng ngày' },
  xyChart: { noData: 'Chưa có số liệu', missing: 'không có', dataCaption: 'Bảng {label}', category: 'Ngày', total: 'Tổng', series: 'Loại', seriesValue: '{name} {value}', totalValue: 'Tổng {value}' },
};
