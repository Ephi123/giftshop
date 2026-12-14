import { tKey } from "./i18n";

// Mesbo's seller policy: shop owners and service owners agree to it before they use their
// page. Change the version whenever the text changes, so every owner is asked to agree again.

export const sellerPolicyVersion = "2026-12-12";

export const sellerPolicy: { title: string; points: string[] }[] = [
  {
    title: tKey("Who can sell"),
    points: [
      tKey("You sell on Mesbo with an account Mesbo made for your business. Keep your password to yourself."),
      tKey("Your business licence and national ID must be real, yours, and up to date. Mesbo checks them before you can add anything."),
      tKey("Google's AI takes a first look at your national ID to help Mesbo check it. Only Mesbo staff see your papers."),
    ],
  },
  {
    title: tKey("What you sell"),
    points: [
      tKey("Describe every product or service honestly, with your own real photos."),
      tKey("Don't sell anything illegal, stolen, fake, unsafe or made for adults only."),
      tKey("Keep your stock and opening hours right, so customers can trust what they see."),
      tKey("Mesbo checks each new product or service, and each change, before customers see it."),
    ],
  },
  {
    title: tKey("Prices and money"),
    points: [
      tKey("You set your own price. Mesbo adds its service charge on top, and customers pay shipping by distance."),
      tKey("Mesbo can change its service charge; you always get your own price for each one sold."),
      tKey("Money from delivered orders and finished bookings is yours to withdraw. Mesbo may hold it while a customer's report is looked at."),
    ],
  },
  {
    title: tKey("Orders and customers"),
    points: [
      tKey("Have every order ready on time, as described, and well packed."),
      tKey("Be polite to customers, delivery people and Mesbo staff."),
      tKey("Use a customer's name, phone and address only for their order, and never share them."),
    ],
  },
  {
    title: tKey("Ratings, reports and Mesbo's decisions"),
    points: [
      tKey("Customers can rate what they bought and report a problem to Mesbo."),
      tKey("Mesbo looks at every report. It can warn you, take a product or service off the shop, or turn your account off, and it tells you why."),
      tKey("If Mesbo changes this policy, you are asked to agree again before you go on."),
    ],
  },
];
