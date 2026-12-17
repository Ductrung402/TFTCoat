export type Language = 'vi' | 'en';

const EN_DICT: Record<string, string> = {
  'Chưa có mã đội hình Riot Team Planner hợp lệ trong clipboard':
    'No valid Riot Team Planner code found in clipboard',
  'Đã nhập đội hình từ mã Riot Team Planner': 'Imported comp from Riot Team Planner code',
  'Đã sao chép mã đội hình vào clipboard': 'Copied Team Planner code to clipboard',
  'Không tìm thấy file cấu hình game': 'Game config file not found',
  'Thoát game trước rồi bấm lại. Game đang chạy sẽ ghi đè cấu hình lúc thoát.':
    'Exit the game first and retry. Running game overwrites config on exit.',
  'Đã chuyển sang chế độ Không viền (Borderless)': 'Switched game to Borderless mode',
  'Thiếu chống chịu': 'Needs frontline',
  'Thiếu sát thương': 'Needs damage',
  'Đội hình cân bằng': 'Balanced frontline & damage',
  'Cần tối thiểu 3 tướng trên sân': 'Need at least 3 units on board',
  'Cảnh báo chuỗi thua 4 trận tại 2-6': '4-loss streak alert at Stage 2-6',
};

export function translate(
  key: string,
  lang: Language = 'vi',
  params?: Record<string, string | number>,
): string {
  const base = lang === 'en' ? (EN_DICT[key] ?? key) : key;
  if (!params) return base;
  return base.replace(/\{(\w+)\}/g, (_, k: string) =>
    params[k] !== undefined ? String(params[k]) : `{${k}}`,
  );
}
