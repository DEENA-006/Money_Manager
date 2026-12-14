import type { AppLocale } from "@/config/app";

export type CategoryType = "expense" | "income";

export interface DefaultCategoryTemplate {
  systemKey: string;
  defaultName: string;
  labels: Record<AppLocale, string>;
  icon: string;
  type: CategoryType;
  sortOrder: number;
}

export const DEFAULT_CATEGORY_PACK: readonly DefaultCategoryTemplate[] = [
  {
    systemKey: "food",
    defaultName: "Food",
    labels: { en: "Food", ta: "உணவு", hi: "भोजन" },
    icon: "utensils",
    type: "expense",
    sortOrder: 10,
  },
  {
    systemKey: "snacks",
    defaultName: "Snacks",
    labels: { en: "Snacks", ta: "சிற்றுண்டி", hi: "नाश्ता" },
    icon: "coffee",
    type: "expense",
    sortOrder: 20,
  },
  {
    systemKey: "transport_fuel",
    defaultName: "Transport/Fuel",
    labels: {
      en: "Transport/Fuel",
      ta: "போக்குவரத்து/எரிபொருள்",
      hi: "यातायात/ईंधन",
    },
    icon: "car",
    type: "expense",
    sortOrder: 30,
  },
  {
    systemKey: "rent",
    defaultName: "Rent",
    labels: { en: "Rent", ta: "வாடகை", hi: "किराया" },
    icon: "home",
    type: "expense",
    sortOrder: 40,
  },
  {
    systemKey: "bills",
    defaultName: "Bills",
    labels: { en: "Bills", ta: "பில்கள்", hi: "बिल" },
    icon: "receipt",
    type: "expense",
    sortOrder: 50,
  },
  {
    systemKey: "health",
    defaultName: "Health",
    labels: { en: "Health", ta: "மருத்துவம்", hi: "स्वास्थ्य" },
    icon: "heart-pulse",
    type: "expense",
    sortOrder: 60,
  },
  {
    systemKey: "groceries",
    defaultName: "Groceries",
    labels: { en: "Groceries", ta: "மளிகை", hi: "किराना" },
    icon: "shopping-basket",
    type: "expense",
    sortOrder: 70,
  },
  {
    systemKey: "clothes",
    defaultName: "Clothes",
    labels: { en: "Clothes", ta: "ஆடைகள்", hi: "कपड़े" },
    icon: "shirt",
    type: "expense",
    sortOrder: 80,
  },
  {
    systemKey: "education",
    defaultName: "Education",
    labels: { en: "Education", ta: "கல்வி", hi: "शिक्षा" },
    icon: "graduation-cap",
    type: "expense",
    sortOrder: 90,
  },
  {
    systemKey: "gifts_festivals",
    defaultName: "Gifts/Festivals",
    labels: {
      en: "Gifts/Festivals",
      ta: "பரிசுகள்/பண்டிகைகள்",
      hi: "उपहार/त्योहार",
    },
    icon: "gift",
    type: "expense",
    sortOrder: 100,
  },
  {
    systemKey: "loans",
    defaultName: "Loans",
    labels: { en: "Loans", ta: "கடன்கள்", hi: "ऋण" },
    icon: "landmark",
    type: "expense",
    sortOrder: 110,
  },
  {
    systemKey: "others",
    defaultName: "Others",
    labels: { en: "Others", ta: "மற்றவை", hi: "अन्य" },
    icon: "circle-ellipsis",
    type: "expense",
    sortOrder: 120,
  },
  {
    systemKey: "salary_income",
    defaultName: "Salary/Income",
    labels: {
      en: "Salary/Income",
      ta: "சம்பளம்/வருமானம்",
      hi: "वेतन/आय",
    },
    icon: "wallet",
    type: "income",
    sortOrder: 130,
  },
] as const;

const DEFAULT_CATEGORY_LABEL_BY_KEY = new Map(
  DEFAULT_CATEGORY_PACK.map((item) => [item.systemKey, item.labels])
);

export interface UserCategoryDisplayInput {
  name: string;
  system_key: string | null;
  is_custom_name: boolean;
}

/**
 * Category names are stored per user and translated for the default pack only.
 * Once a user renames a category (is_custom_name = true) or creates a custom category,
 * their own stored name is always displayed verbatim.
 */
export function resolveCategoryLabel(
  category: UserCategoryDisplayInput,
  locale: AppLocale
): string {
  if (!category.is_custom_name && category.system_key) {
    const labels = DEFAULT_CATEGORY_LABEL_BY_KEY.get(category.system_key);
    const translated = labels?.[locale] ?? labels?.en;
    if (translated) {
      return translated;
    }
  }
  return category.name;
}
