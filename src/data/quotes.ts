export interface BilingualQuote {
  en: string;
  vi: string;
}

export const STREAK_QUOTES: BilingualQuote[] = [
  {
    en: 'Small steps every day lead to big Band jumps.',
    vi: 'Mỗi ngày tiến một bước nhỏ, điểm Band sẽ bật lên thật xa.',
  },
  {
    en: 'Consistency beats intensity — keep your flame alive!',
    vi: 'Đều đặn thắng bứt tốc — giữ ngọn lửa chuỗi học luôn cháy nhé!',
  },
  {
    en: 'Five minutes of focus today saves hours of panic tomorrow.',
    vi: 'Năm phút tập trung hôm nay bằng cả giờ cuống cuồng ngày mai.',
  },
  {
    en: 'Every word you pin today is a mistake you avoid on exam day.',
    vi: 'Mỗi từ bạn ghim lại hôm nay là một lỗi bạn tránh được trong phòng thi.',
  },
  {
    en: 'Progress is quiet at first, then unmistakable.',
    vi: 'Tiến bộ lúc đầu luôn âm thầm, nhưng đến lúc nhìn lại sẽ rất rõ ràng.',
  },
  {
    en: 'You do not have to be perfect; you just have to show up.',
    vi: 'Bạn không cần hoàn hảo ngay, chỉ cần có mặt và học mỗi ngày.',
  },
  {
    en: 'Strong vocabulary is built one honest review at a time.',
    vi: 'Vốn từ vững vàng được xây từ từng lượt ôn thật tâm mỗi ngày.',
  },
  {
    en: 'Future you will thank today’s you for keeping the streak.',
    vi: 'Phiên bản tương lai sẽ cảm ơn bạn của hôm nay vì đã giữ chuỗi.',
  },
  {
    en: 'Master the basics cleanly, and high-band words follow naturally.',
    vi: 'Nắm chắc nền tảng rồi những từ Band cao sẽ đến rất tự nhiên.',
  },
  {
    en: 'Rest when tired, never quit when close.',
    vi: 'Mệt thì nghỉ một chút, đừng bỏ cuộc khi đã đi được xa thế này.',
  },
  {
    en: 'One word learned well beats ten words skimmed fast.',
    vi: 'Hiểu sâu một từ hơn đọc lướt mười từ.',
  },
  {
    en: 'Keep stacking days — fluency loves stubborn learners.',
    vi: 'Cứ tích lũy từng ngày nhé, tiếng Anh rất thích người kiên trì.',
  },
];

export function getQuoteForDate(dateKey: string): BilingualQuote {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return STREAK_QUOTES[hash % STREAK_QUOTES.length];
}
