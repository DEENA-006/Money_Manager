import type { AppLocale } from "@/config/app";
import type { LocalCategory } from "@/lib/offline/db";
import { resolveCategoryLabel } from "@/lib/categories/defaults";
import { addDaysIso } from "@/lib/recurring/schedule";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";

function isValidIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export interface SmartBarParseResult {
  amount: string | null;
  item: string | null;
  txDate: string | null;
  dateLabel: "today" | "yesterday" | "explicit" | null;
  type: "expense" | "income" | null;
  categoryId: string | null;
  categoryLabel: string | null;
  unclearAmount: boolean;
  unclearCategory: boolean;
  hasAnySignal: boolean;
}

const SYSTEM_KEY_KEYWORDS: Record<string, readonly string[]> = {
  food: [
    "food",
    "lunch",
    "dinner",
    "breakfast",
    "tiffin",
    "biryani",
    "meals",
    "hotel",
    "restaurant",
    "swiggy",
    "zomato",
    "dosa",
    "idli",
    "rice plate",
    "சாப்பாடு",
    "உணவு",
    "டிபன்",
    "பிரியாணி",
    "இட்லி",
    "தோசை",
    "மதிய உணவு",
    "இரவு உணவு",
    "காலை உணவு",
    "भोजन",
    "खाना",
    "लंच",
    "डिनर",
    "रोटी",
    "बिरयानी",
  ],
  snacks: [
    "snack",
    "snacks",
    "tea",
    "coffee",
    "chai",
    "juice",
    "cake",
    "samosa",
    "puff",
    "biscuit",
    "ice cream",
    "bakery",
    "டீ",
    "தேநீர்",
    "காபி",
    "சிற்றுண்டி",
    "ஜூஸ்",
    "பலகாரம்",
    "பிஸ்கட்",
    "வடை",
    "चाय",
    "कॉफ़ी",
    "कॉफी",
    "समोसा",
    "जूस",
    "नाश्ता",
  ],
  transport_fuel: [
    "petrol",
    "diesel",
    "fuel",
    "gasoline",
    "auto",
    "cab",
    "uber",
    "ola",
    "rapido",
    "bus",
    "train",
    "metro",
    "ticket",
    "toll",
    "parking",
    "transport",
    "பெட்ரோல்",
    "டீசல்",
    "எரிபொருள்",
    "பஸ்",
    "பேருந்து",
    "ஆட்டோ",
    "ரயில்",
    "மெட்ரோ",
    "பயணம்",
    "पेट्रोल",
    "डीज़ल",
    "ऑटो",
    "टैक्सी",
    "बस",
    "मेट्रो",
    "टिकट",
  ],
  rent: [
    "rent",
    "house rent",
    "room rent",
    "pg",
    "hostel",
    "வாடகை",
    "வீட்டு வாடகை",
    "किराया",
    "मकान किराया",
    "रूम रेंट",
  ],
  bills: [
    "bill",
    "bills",
    "eb",
    "electricity",
    "power",
    "water",
    "gas",
    "cylinder",
    "wifi",
    "internet",
    "broadband",
    "mobile",
    "recharge",
    "dth",
    "பில்",
    "மின்சாரம்",
    "கரண்ட்",
    "ரீசார்ஜ்",
    "கேஸ்",
    "இணையம்",
    "தண்ணீர்",
    "बिल",
    "बिजली",
    "पानी",
    "गैस",
    "वाईफाई",
    "रिचार्ज",
    "इंटरनेट",
  ],
  health: [
    "health",
    "doctor",
    "hospital",
    "clinic",
    "medicine",
    "pharmacy",
    "tablet",
    "medical",
    "checkup",
    "lab",
    "மருந்து",
    "மருத்துவம்",
    "மருத்துவமனை",
    "டாக்டர்",
    "दवा",
    "दवाई",
    "डॉक्टर",
    "अस्पताल",
    "इलाज",
  ],
  groceries: [
    "grocery",
    "groceries",
    "milk",
    "curd",
    "veg",
    "vegetable",
    "vegetables",
    "fruits",
    "rice",
    "oil",
    "provision",
    "supermarket",
    "dmart",
    "kirana",
    "மளிகை",
    "பால்",
    "காய்கறி",
    "காய்கறிகள்",
    "பழம்",
    "அரிசி",
    "எண்ணெய்",
    "सब्जी",
    "सब्जियां",
    "किराना",
    "दूध",
    "चावल",
    "तेल",
    "फल",
    "राशन",
  ],
  clothes: [
    "clothes",
    "cloth",
    "shirt",
    "pant",
    "jeans",
    "saree",
    "dress",
    "shoes",
    "sandals",
    "tailor",
    "துணி",
    "ஆடை",
    "சட்டை",
    "புடவை",
    "காலணி",
    "कपड़े",
    "शर्ट",
    "साड़ी",
    "जूते",
  ],
  education: [
    "education",
    "school",
    "college",
    "tuition",
    "fees",
    "fee",
    "book",
    "books",
    "notebook",
    "pen",
    "course",
    "exam",
    "கல்வி",
    "பள்ளி",
    "கல்லூரி",
    "கட்டணம்",
    "புத்தகம்",
    "स्कूल",
    "कॉलेज",
    "फीस",
    "किताब",
    "कोर्स",
  ],
  gifts_festivals: [
    "gift",
    "gifts",
    "festival",
    "festivals",
    "diwali",
    "pongal",
    "christmas",
    "eid",
    "wedding",
    "birthday",
    "pooja",
    "temple",
    "பரிசு",
    "பண்டிகை",
    "தீபாவளி",
    "பொங்கல்",
    "திருமணம்",
    "கோவில்",
    "उपहार",
    "गिफ्ट",
    "त्योहार",
    "दिवाली",
    "होली",
    "शादी",
    "मंदिर",
  ],
  loans: [
    "loan",
    "loans",
    "emi",
    "debt",
    "repay",
    "installment",
    "கடன்",
    "தவணை",
    "लोन",
    "ईएमआई",
    "कर्ज",
  ],
  salary_income: [
    "salary",
    "income",
    "wage",
    "wages",
    "bonus",
    "paycheck",
    "stipend",
    "freelance",
    "refund",
    "cashback",
    "dividend",
    "received",
    "சம்பளம்",
    "வருமானம்",
    "ஊதியம்",
    "போனஸ்",
    "वेतन",
    "सैलरी",
    "तनख्वाह",
    "बोनस",
    "आय",
    "कमाई",
  ],
};

const INCOME_KEYWORDS = [
  "salary",
  "income",
  "wage",
  "wages",
  "bonus",
  "paycheck",
  "stipend",
  "freelance",
  "refund",
  "cashback",
  "dividend",
  "received",
  "earned",
  "credited",
  "சம்பளம்",
  "வருமானம்",
  "ஊதியம்",
  "போனஸ்",
  "பணம் வந்தது",
  "वेतन",
  "सैलरी",
  "तनख्वाह",
  "बोनस",
  "आय",
  "कमाई",
];

function containsToken(haystackLower: string, keyword: string): boolean {
  const kw = keyword.toLowerCase();
  if (/^[a-z0-9 ]+$/.test(kw)) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(haystackLower);
  }
  return haystackLower.includes(kw);
}

export function parseSmartBarInput(
  rawText: string,
  categories: LocalCategory[],
  todayDate: string,
  locale: AppLocale
): SmartBarParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      amount: null,
      item: null,
      txDate: null,
      dateLabel: null,
      type: null,
      categoryId: null,
      categoryLabel: null,
      unclearAmount: false,
      unclearCategory: false,
      hasAnySignal: false,
    };
  }

  let working = trimmed;
  let txDate: string | null = null;
  let dateLabel: "today" | "yesterday" | "explicit" | null = null;

  // 1. Extract explicit ISO date (YYYY-MM-DD) or DD/MM(/YYYY) first
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(working);
  if (isoMatch && isValidIsoDate(isoMatch[1])) {
    txDate = isoMatch[1];
    dateLabel = "explicit";
    working = working.replace(isoMatch[0], " ");
  } else {
    const dmyMatch = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(working);
    if (dmyMatch) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      const rawYear = dmyMatch[3];
      const currentYear = Number(todayDate.split("-")[0]);
      const year = rawYear
        ? rawYear.length === 2
          ? 2000 + Number(rawYear)
          : Number(rawYear)
        : currentYear;
      const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(
        2,
        "0"
      )}-${String(day).padStart(2, "0")}`;
      if (isValidIsoDate(candidate)) {
        txDate = candidate;
        dateLabel = "explicit";
        working = working.replace(dmyMatch[0], " ");
      }
    }
  }

  // 2. Extract relative date words (English, Tamil & Hindi)
  if (!txDate) {
    const yesterdayPatterns = [
      /\byesterday\b/i,
      /\byst\b/i,
      /\bnetru\b/i,
      /\bnethu\b/i,
      /நேற்று/g,
      /कल/g,
    ];
    for (const pat of yesterdayPatterns) {
      if (pat.test(working)) {
        txDate = addDaysIso(todayDate, -1);
        dateLabel = "yesterday";
        working = working.replace(pat, " ");
        break;
      }
    }
  }

  if (!txDate) {
    const todayPatterns = [/\btoday\b/i, /\btdy\b/i, /\bindru\b/i, /இன்று/g, /आज/g];
    for (const pat of todayPatterns) {
      if (pat.test(working)) {
        txDate = todayDate;
        dateLabel = "today";
        working = working.replace(pat, " ");
        break;
      }
    }
  }

  // 3. Extract monetary amount (must be unambiguous: exactly 1 numeric token)
  const amountRegex =
    /(?:₹|\$|€|£|rs\.?|inr)?\s*(\d{1,9}(?:,\d{2,3})*(?:\.\d{1,2})?)\s*(?:₹|rs\.?|inr|rupees?|ரூபாய்|ரூ|रुपये|रुपए|रु\.?)?/gi;
  const numericMatches = [...working.matchAll(amountRegex)].filter(
    (m) => m[1] !== undefined
  );

  let amount: string | null = null;
  let unclearAmount = false;

  if (numericMatches.length === 1) {
    const rawNum = numericMatches[0][1].replace(/,/g, "");
    try {
      if (parseDecimalMoneyToMinor(rawNum, "INR") > BigInt(0)) {
        amount = rawNum;
        working = working.replace(numericMatches[0][0], " ");
      } else {
        unclearAmount = true;
      }
    } catch {
      unclearAmount = true;
    }
  } else {
    unclearAmount = true;
  }

  // Clean leftover currency & conversational voice filler words from remaining item text
  working = working
    .replace(
      /(?:^|\s)(?:₹|\$|€|£|rs\.?|inr|rupees?|ரூபாய்|ரூ|रुपये|रुपए|रु\.?)(?=\s|$)/gi,
      " "
    )
    .replace(/\b(?:spent|paid|bought|for|on|rupees?|bucks|earned|received)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const item = working.length > 0 ? working : null;

  // 4. Detect type (income vs expense)
  const lowerFull = trimmed.toLowerCase();
  const isIncome = INCOME_KEYWORDS.some((kw) => containsToken(lowerFull, kw));
  const type: "income" | "expense" = isIncome ? "income" : "expense";

  // 5. Match category (visible categories only, matching custom names or bilingual keywords)
  const visibleCategories = categories.filter((c) => !c.is_hidden);
  let matchedCategory: LocalCategory | null = null;

  // First check explicit category label match (stored name or localized label)
  for (const cat of visibleCategories) {
    const localized = resolveCategoryLabel(cat, locale).toLowerCase();
    const stored = cat.name.toLowerCase();
    if (
      (localized && containsToken(lowerFull, localized)) ||
      (stored && containsToken(lowerFull, stored))
    ) {
      matchedCategory = cat;
      break;
    }
  }

  // Next check bilingual keyword mappings
  if (!matchedCategory) {
    for (const [systemKey, keywords] of Object.entries(SYSTEM_KEY_KEYWORDS)) {
      if (keywords.some((kw) => containsToken(lowerFull, kw))) {
        const candidate = visibleCategories.find((c) => c.system_key === systemKey);
        if (candidate) {
          matchedCategory = candidate;
          break;
        }
      }
    }
  }

  const finalType = matchedCategory ? matchedCategory.type : type;
  const unclearCategory = !matchedCategory && Boolean(item || amount);

  return {
    amount,
    item,
    txDate,
    dateLabel,
    type: finalType,
    categoryId: matchedCategory?.id ?? null,
    categoryLabel: matchedCategory
      ? resolveCategoryLabel(matchedCategory, locale)
      : null,
    unclearAmount,
    unclearCategory,
    hasAnySignal: Boolean(amount || item || txDate || matchedCategory),
  };
}
