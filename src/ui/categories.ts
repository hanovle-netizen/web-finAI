// Карта значков категорий — перенос mobile/lib/category_icons.dart.
import { h } from '../dom';
import { icon } from './icons';

export const CATEGORY_ICONS: Record<string, [glyph: string, label: string]> = {
  shopping_cart: ['shopping_cart_outlined', 'Покупки'],
  cafe: ['local_cafe_outlined', 'Кафе'],
  car: ['directions_car_outlined', 'Транспорт'],
  home: ['home_outlined', 'Жильё'],
  health: ['medical_services_outlined', 'Здоровье'],
  clothing: ['checkroom_outlined', 'Одежда'],
  gaming: ['sports_esports_outlined', 'Игры'],
  subscriptions: ['subscriptions_outlined', 'Подписки'],
  books: ['menu_book_outlined', 'Образование'],
  bad_habits: ['smoking_rooms_outlined', 'Вредные привычки'],
  receipt: ['receipt_long_outlined', 'Прочее'],
  fastfood: ['fastfood_outlined', 'Фастфуд'],
  travel: ['flight_outlined', 'Путешествия'],
  gift: ['card_giftcard_outlined', 'Подарки'],
  work: ['work_outline', 'Работа'],
  freelance: ['laptop_mac_outlined', 'Фриланс'],
  money: ['payments_outlined', 'Доход'],
  bank: ['account_balance_outlined', 'Банк'],
  pets: ['pets_outlined', 'Питомцы'],
  repair: ['build_outlined', 'Ремонт'],
  beauty: ['spa_outlined', 'Красота'],
  education: ['school_outlined', 'Учёба'],
  sports: ['sports_soccer_outlined', 'Спорт'],
  entertainment: ['movie_outlined', 'Развлечения'],
  internet: ['public', 'Интернет'],
  phone: ['smartphone_outlined', 'Связь'],
  utilities: ['bolt_outlined', 'Коммуналка'],
  insurance: ['shield_outlined', 'Страховка'],
  taxes: ['request_quote_outlined', 'Налоги'],
  kids: ['child_care_outlined', 'Дети'],
  charity: ['volunteer_activism_outlined', 'Благотворительность'],
  investment: ['trending_up', 'Инвестиции'],
  savings: ['savings_outlined', 'Накопления'],
  fuel: ['local_gas_station_outlined', 'Топливо'],
  public_transport: ['directions_bus_outlined', 'Общественный транспорт'],
  bonus: ['emoji_events_outlined', 'Премия'],
  electronics: ['devices_outlined', 'Техника'],
  furniture: ['chair_outlined', 'Мебель'],
  debt: ['credit_card_outlined', 'Долг/кредит'],
  refund: ['replay_outlined', 'Возврат'],
  other: ['category_outlined', 'Другое'],
};

/** Эмодзи из старых данных. */
const LEGACY: Record<string, string> = {
  '🛒': 'shopping_cart', '☕': 'cafe', '🚗': 'car', '🏠': 'home', '💊': 'health', '👕': 'clothing',
  '🎮': 'gaming', '📱': 'subscriptions', '📚': 'books', '🚬': 'bad_habits', '🧾': 'receipt',
  '🍔': 'fastfood', '✈️': 'travel', '🎁': 'gift', '💼': 'work', '💻': 'freelance', '💰': 'money',
  '🏦': 'bank', '🐾': 'pets', '🔧': 'repair', '💅': 'beauty', '🎓': 'education', '⚽': 'sports',
  '🎬': 'entertainment',
};

export const categoryGlyph = (key: string): string => CATEGORY_ICONS[LEGACY[key] ?? key]?.[0] ?? 'category_outlined';

export const badge = (key: string, color: string, size = 40): HTMLElement =>
  h(
    'div',
    { class: 'badge', style: `width:${size}px;height:${size}px;background:color-mix(in srgb, ${color} 15%, transparent)` },
    icon(categoryGlyph(key), { color, size: size * 0.52 }),
  );
