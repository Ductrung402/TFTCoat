import { translate, type Language } from '@core/i18n/i18n';

const EXTRA_EN: Record<string, string> = {
  // Navigation & Topbar
  'Đội hình': 'Comps',
  'Đội hình Meta': 'Meta Comps',
  'Gợi ý xoay bài (Flex)': 'Flex Builder',
  'Giàn trận đầu game': 'Early Formations',
  'Thư viện & Tier List': 'Library & Tier Lists',
  'Tướng': 'Champions',
  'Trang bị & Ma trận ghép': 'Items & Recipe Matrix',
  'Lõi nâng cấp': 'Augments',
  'Tộc / Hệ & Ấn': 'Traits & Emblems',
  'Cơ chế mùa & Balance': 'Set Mechanics & Balance',
  'Lịch sử & Replay': 'History & Replay',
  'Cài đặt': 'Settings',
  'Đồng bộ Meta': 'Sync Meta',
  'Mở Pinned Panel': 'Toggle Pinned Panel',
  'Đang ghim': 'Pinned',
  'Chưa ghim đội hình': 'No comp pinned',

  // Comps & Flex
  'Tìm bài meta hoặc tên tướng...': 'Search comps or champions...',
  'Tất cả': 'All',
  'Nhập mã': 'Import Code',
  'Tạo bài 4×7': 'Build 4×7',
  'Copy mã Riot Team Planner': 'Copy Riot Team Planner',
  'Ghim lên Overlay': 'Pin to Overlay',
  'Đang ghim (Bấm để bỏ)': 'Pinned (Click to unpin)',
  'Sơ đồ bàn cờ mục tiêu (4×7 Hex)': 'Target Board Plan (4×7 Hex)',
  'Trang bị & Lõi ưu tiên': 'Core Items & Augments',
  'Ghi chú xếp bài': 'Positioning Notes',
  'Xếp hạng Flex Engine (75% Đồ / 25% Lõi)': 'Flex Engine Ranking (75% Items / 25% Augments)',
  'Chọn Trang bị / Mảnh': 'Pick Items / Components',
  'Tướng đang giữ': 'Held Champions',
  'Lõi công nghệ đã chọn': 'Picked Augments',
  'Ghim': 'Pin',
  'Xoá lựa chọn': 'Clear selection',

  // Early & Library
  'Hướng dẫn giữ máu đầu trận (Stage 2–3 Holder Boards)': 'Early Stage 2–3 Holder Boards',
  'Ma trận công thức ghép trang bị (2 mảnh)': '2-Component Recipe Matrix',
  'Bảng xếp hạng theo Tier': 'Tier List Ranking',

  // History & Settings
  'Tổng số trận': 'Total Games',
  'Hạng TB': 'Avg Place',
  'Tỷ lệ Top 4': 'Top 4 Rate',
  'Tỷ lệ Top 1': 'Win Rate',
  'Bắt đầu quay MP4 (Opt-in)': 'Start MP4 Record (Opt-in)',
  'Dừng quay MP4': 'Stop MP4 Record',
  'Chấm bài tự động': 'Run AI Review',
  'Báo cáo 5 Trục': '5-Axis Match Report',
  'Dòng thời gian': 'Match Timeline',
  'Công cụ trong trận': 'In-Game Overlays',
  'Phím tắt': 'Hotkeys',
  'Hiển thị & Vision': 'Display & Vision',
  'Chung & Chẩn đoán': 'General & Diagnostics',
  'Khôi phục mặc định': 'Reset Defaults',
  'Ép Game sang Không viền (Borderless)': 'Force Borderless Mode',
  'Xuất gói chẩn đoán': 'Export Diagnostics',
  'Kiểm tra cập nhật': 'Check Update',

  // Overlays
  'Chưa chốt bài': 'No comp pinned',
  'Đổi': 'Pick',
  'Đóng': 'Close',
  'Bỏ chốt': 'Unpin',
  'Sửa': 'Edit',
  'Mã': 'Code',
  'Mở app': 'Main App',
  'Độ đậm': 'Opacity',
  'Đủ bộ': 'All',
  'Đầu trận': 'Early',
  'Giữa trận': 'Mid',
  'Cuối trận': 'Late',
  'KHAY ĐỒ': 'ITEM TRAY',
  'MẢNH ĐANG CÓ GHÉP RA': 'CRAFTABLE NOW',
  'THIẾU 1 MẢNH': 'ONE COMPONENT AWAY',
  'ƯU TIÊN TRANG BỊ': 'CARRY PRIORITY',
  'KHAY': 'BENCH',
  'TRÊN TƯỚNG': 'EQUIPPED',
  'ĐI CHỢ': 'CAROUSEL',
  'RƯƠNG ĐỒ': 'ARMORY',
  'Chủ lực': 'Carry',
  'Trong bài': 'In Comp',
  'Ưu tiên': 'Priority',
  'Mở khoá tướng': 'Champion Unlocks',
  'Mốc thưởng': 'Reward Track',
  'Hỏi nhanh trong trận': 'Quick In-Match Coach',
  'Xoá': 'Clear',
  'Gửi': 'Send',
  'Tank': 'Tank',
  'Dame': 'Damage',
  'Gợi ý xoay bài': 'Flex Pivot',
  'Chốt': 'Pin Comp',
};

export function t(
  key: string,
  lang: Language = 'vi',
  params?: Record<string, string | number>,
): string {
  const mapped = lang === 'en' ? (EXTRA_EN[key] ?? translate(key, 'en', params)) : key;
  if (!params) return mapped;
  return mapped.replace(/\{(\w+)\}/g, (_, k: string) =>
    params[k] !== undefined ? String(params[k]) : `{${k}}`,
  );
}

export function loc(text: { vi: string; en: string }, lang: Language = 'vi'): string {
  return lang === 'en' ? text.en || text.vi : text.vi || text.en;
}
