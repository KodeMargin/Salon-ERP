/**
 * A ready-made salon menu: the usual categories and services with typical minutes. Owners tick what they offer and set
 * their own prices (Services → Add from the salon menu). The category names also seed the category field's suggestions.
 * No imports: tests may load this file directly.
 */
export const SERVICE_MENU: { category: string; services: [name: string, minutes: number][] }[] = [
  { category: "Hair", services: [
    ["Women's haircut", 45], ["Men's haircut", 30], ["Kids' haircut", 20], ["Wash & blow-dry", 30], ["Hair colour", 90],
    ["Highlights", 120], ["Hair spa", 60], ["Keratin treatment", 150], ["Hair straightening", 180]] },
  { category: "Barber", services: [["Beard trim", 15], ["Clean shave", 30], ["Haircut & beard", 45], ["Head shave", 30]] },
  { category: "Nails", services: [
    ["Manicure", 30], ["Gel manicure", 45], ["Pedicure", 45], ["Gel pedicure", 60], ["Acrylic full set", 90],
    ["Nail art", 30], ["Gel removal", 20]] },
  { category: "Massage", services: [
    ["Head massage", 30], ["Back & shoulder massage", 30], ["Foot reflexology", 45], ["Full body massage", 60],
    ["Aromatherapy massage", 60], ["Deep tissue massage", 60]] },
  { category: "Skin & facials", services: [["Clean-up", 45], ["Classic facial", 60], ["Brightening facial", 75], ["Acne treatment", 60]] },
  { category: "Waxing & threading", services: [
    ["Eyebrow threading", 10], ["Upper lip threading", 5], ["Full face threading", 20], ["Underarm wax", 15],
    ["Full arm wax", 30], ["Full leg wax", 45]] },
  { category: "Lashes & brows", services: [["Lash extensions", 120], ["Lash lift", 60], ["Brow tint", 20], ["Brow lamination", 45]] },
  { category: "Makeup", services: [["Party makeup", 60], ["Bridal makeup", 150], ["Saree draping", 30]] },
];

export const MENU_CATEGORIES = SERVICE_MENU.map((c) => c.category);
