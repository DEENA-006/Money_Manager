import {
  Briefcase,
  Car,
  CircleEllipsis,
  Coffee,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Plane,
  Receipt,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Tag,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  coffee: Coffee,
  car: Car,
  home: Home,
  receipt: Receipt,
  "heart-pulse": HeartPulse,
  "shopping-basket": ShoppingBasket,
  shirt: Shirt,
  "graduation-cap": GraduationCap,
  gift: Gift,
  landmark: Landmark,
  "circle-ellipsis": CircleEllipsis,
  wallet: Wallet,
  briefcase: Briefcase,
  plane: Plane,
  "gamepad-2": Gamepad2,
  sparkles: Sparkles,
  tag: Tag,
};

export const AVAILABLE_ICON_KEYS = Object.keys(CATEGORY_ICONS);

export function CategoryIcon({
  name,
  className = "size-4",
}: {
  name?: string | null;
  className?: string;
}) {
  const Icon = (name && CATEGORY_ICONS[name]) || Tag;
  return <Icon className={className} aria-hidden="true" />;
}
