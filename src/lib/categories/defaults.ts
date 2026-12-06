import type { AppLocale } from "@/config/app";
import { translate } from "@/lib/i18n";

export type CategoryType = "expense" | "income";

export interface DefaultCategoryTemplate {
  systemKey: string;
  defaultName: string;
  icon: string;
  type: CategoryType;
  sortOrder: number;
}

export const DEFAULT_CATEGORY_PACK: readonly DefaultCategoryTemplate[] = [
  {
    systemKey: "food",
    defaultName: "Food",
    icon: "utensils",
    type: "expense",
    sortOrder: 10,
  },
  {
    systemKey: "snacks",
    defaultName: "Snacks",
    icon: "coffee",
    type: "expense",
    sortOrder: 20,
  },
  {
    systemKey: "transport_fuel",
    defaultName: "Transport/Fuel",
    icon: "car",
    type: "expense",
    sortOrder: 30,
  },
  {
    systemKey: "rent",
    defaultName: "Rent",
    icon: "home",
    type: "expense",
    sortOrder: 40,
  },
  {
    systemKey: "bills",
    defaultName: "Bills",
    icon: "receipt",
    type: "expense",
    sortOrder: 50,
  },
  {
    systemKey: "health",
    defaultName: "Health",
    icon: "heart-pulse",
    type: "expense",
    sortOrder: 60,
  },
  {
    systemKey: "groceries",
    defaultName: "Groceries",
    icon: "shopping-basket",
    type: "expense",
    sortOrder: 70,
  },
  {
    systemKey: "clothes",
    defaultName: "Clothes",
    icon: "shirt",
    type: "expense",
    sortOrder: 80,
  },
  {
    systemKey: "education",
    defaultName: "Education",
    icon: "graduation-cap",
    type: "expense",
    sortOrder: 90,
  },
  {
    systemKey: "gifts_festivals",
    defaultName: "Gifts/Festivals",
    icon: "gift",
    type: "expense",
    sortOrder: 100,
  },
  {
    systemKey: "loans",
    defaultName: "Loans",
    icon: "landmark",
    type: "expense",
    sortOrder: 110,
  },
  {
    systemKey: "others",
    defaultName: "Others",
    icon: "circle-ellipsis",
    type: "expense",
    sortOrder: 120,
  },
  {
    systemKey: "salary_income",
    defaultName: "Salary/Income",
    icon: "wallet",
    type: "income",
    sortOrder: 130,
  },
] as const;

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
    const key = `categories.${category.system_key}`;
    const translated = translate(locale, key);
    if (translated !== key) {
      return translated;
    }
  }
  return category.name;
}
