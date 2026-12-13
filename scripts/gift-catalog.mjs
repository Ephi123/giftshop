// The gift catalogue: categories and products, in English and Amharic.
// Run `node scripts/gift-catalog.mjs` after editing. It writes:
//   database/seed-gift-catalog.sql  (load it with psql, or the app's seed step)
//   app/lib/i18n/am-catalog.ts      (Amharic names/descriptions shown in the shop)
// Photos are from Unsplash (free to use under the Unsplash License).
// Prices are in birr.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

export const categories = [
  { slug: "flowers", name: "Flowers", am: "አበቦች" },
  { slug: "coffee-ceremony", name: "Coffee & ceremony", am: "ቡና እና ሥነ ሥርዓት" },
  { slug: "treats", name: "Treats", am: "ጣፋጮች" },
  { slug: "habesha-clothing", name: "Habesha clothing", am: "የሀበሻ ልብስ" },
  { slug: "jewelry", name: "Jewelry", am: "ጌጣጌጥ" },
  { slug: "for-him", name: "For him", am: "ለእሱ" },
  { slug: "beauty-self-care", name: "Beauty & self-care", am: "ውበት እና እንክብካቤ" },
  { slug: "for-the-home", name: "For the home", am: "ለቤት" },
  { slug: "little-keepsakes", name: "Little keepsakes", am: "ትናንሽ ማስታወሻዎች" },
  { slug: "for-kids", name: "For kids", am: "ለልጆች" },
  { slug: "gift-hampers", name: "Gift hampers", am: "የስጦታ ቅርጫቶች" },
];

// Labels shown on the product photo.
export const tags = {
  "Bestseller": "በብዛት የተሸጠ",
  "Made in Ethiopia": "በኢትዮጵያ የተሰራ",
  "Handmade": "በእጅ የተሰራ",
  "Holiday pick": "የበዓል ምርጫ",
  "Addis Ababa only": "አዲስ አበባ ውስጥ ብቻ",
  "New": "አዲስ",
};

// Colour and size option names.
export const options = {
  "Brown": "ቡናማ",
  "Black": "ጥቁር",
  "Ivory": "የዝሆን ጥርስ ቀለም",
  "Saffron": "ቢጫ",
};

const p = (n, category, name, am, description, descriptionAm, price, stock, color, tag, images, extra = {}) =>
  ({ n, category, name, am, description, descriptionAm, price, stock, color, tag, images, ...extra });

export const products = [
  // Flowers
  p(1, "flowers", "Twelve Red Roses", "አሥራ ሁለት ቀይ ጽጌረዳዎች",
    "A dozen long-stem red roses, wrapped and ready to say it.",
    "አሥራ ሁለት ረጅም ግንድ ያላቸው ቀይ ጽጌረዳዎች፣ ተጠቅልለው ስሜትዎን ለመግለጽ ዝግጁ።",
    2400, 20, "#f3dfdc", "Bestseller", ["1589095181425-c038b3871b6a"]),
  p(2, "flowers", "Blush & White Roses", "ሮዝ እና ነጭ ጽጌረዳዎች",
    "Soft pink and white roses for a gentle hello.",
    "ለለስላሳ ሰላምታ ሮዝ እና ነጭ ጽጌረዳዎች።",
    2100, 15, "#f5e6e4", null, ["1523693916903-027d144a2b7d"]),
  p(3, "flowers", "Golden New Year Bunch", "የአዲስ ዓመት ወርቃማ እቅፍ",
    "Bright yellow blooms for Enkutatash and every fresh start.",
    "ለእንቁጣጣሽ እና ለማንኛውም አዲስ ጅማሮ ደማቅ ቢጫ አበቦች።",
    950, 30, "#f6ecc9", "Holiday pick", ["1508808787069-421e7986016e"]),
  p(4, "flowers", "Wildflower Jug", "የዱር አበቦች በገንቦ",
    "A colourful mix of wildflowers in a rustic jug they can keep.",
    "የሚያስቀምጡት ገንቦ ውስጥ የተደረጉ ልዩ ልዩ ቀለም ያላቸው የዱር አበቦች።",
    1600, 12, "#e9ecdc", null, ["1763073064881-9bf81eadd3e2"]),
  p(5, "flowers", "Dried Flower Keepsake", "የደረቀ አበባ ማስታወሻ",
    "Dried blooms wrapped in peach paper. They last for months.",
    "በፒች ቀለም ወረቀት የተጠቀለሉ የደረቁ አበቦች። ለወራት ይቆያሉ።",
    1300, 18, "#f2e4d6", "Handmade", ["1622658641558-235f26dd270b"]),

  // Coffee & ceremony
  p(6, "coffee-ceremony", "Hand-Shaped Clay Jebena", "በእጅ የተሰራ የሸክላ ጀበና",
    "A traditional clay coffee pot for brewing buna the slow way.",
    "ቡናን በባህላዊ መንገድ በእርጋታ ለማፍላት የሸክላ ጀበና።",
    1200, 14, "#eadfd3", "Made in Ethiopia", ["1774529233247-d3f34ed11994"]),
  p(7, "coffee-ceremony", "Sini Cup Set", "የሲኒ ስብስብ",
    "Six small handleless cups, painted for the coffee ceremony.",
    "ለቡና ሥነ ሥርዓት የተዘጋጁ፣ ጌጥ ያላቸው ስድስት ትናንሽ ሲኒዎች።",
    850, 25, "#e6e9e3", null, ["1630861412395-62bb8fd671ea"]),
  p(8, "coffee-ceremony", "Yirgacheffe Coffee Beans", "የይርጋጨፌ ቡና",
    "Bright, floral single-origin beans from the Gedeo highlands, 500 g.",
    "ከጌዴኦ ደጋማ አካባቢ የመጣ የአበባ መዓዛ ያለው ቡና፣ 500 ግራም።",
    900, 40, "#efe4d4", "Made in Ethiopia", ["1524350876685-274059332603"]),
  p(9, "coffee-ceremony", "Sidamo Roast", "የሲዳማ ቡና",
    "A medium roast with notes of berry and chocolate, 500 g.",
    "የቤሪ እና የቸኮሌት ጣዕም ያለው መካከለኛ ቁሌት ቡና፣ 500 ግራም።",
    850, 40, "#ece3d6", "Made in Ethiopia", ["1695245503558-5cdb37f49092"]),
  p(10, "coffee-ceremony", "Coffee Ceremony Set", "የቡና ማፍያ ሙሉ ስብስብ",
    "Jebena, sini cups, a rekebot tray and frankincense: everything for a full buna ceremony.",
    "ጀበና፣ ሲኒዎች፣ ረከቦት እና ዕጣን፦ ለሙሉ የቡና ሥነ ሥርዓት የሚያስፈልገው ሁሉ።",
    4800, 8, "#eadcc9", "Bestseller", ["1630861413071-a424a4d6d155"]),

  // Treats
  p(11, "treats", "Wild Forest Honey", "የጫካ ማር",
    "Raw honey with a piece of the comb, from highland beekeepers.",
    "ከደጋ ንብ አናቢዎች የተገኘ፣ ከእንጀራው ጋር ያለ ጥሬ ማር።",
    1100, 24, "#f4e6c4", "Made in Ethiopia", ["1558642452-9d2a7deb7f62"]),
  p(12, "treats", "Gourmet Chocolate Box", "ልዩ የቸኮሌት ሳጥን",
    "Assorted handmade chocolates in a keepsake box.",
    "በሚቀመጥ ሳጥን ውስጥ የተደረጉ ልዩ ልዩ በእጅ የተሰሩ ቸኮሌቶች።",
    1800, 20, "#efe0d8", null, ["1769775264026-fbc4e974dea8"]),
  p(13, "treats", "Happy Birthday Cake", "የልደት ኬክ",
    "Chocolate cake with frosting roses and a birthday message.",
    "የክሬም ጽጌረዳ እና የልደት መልዕክት ያለው የቸኮሌት ኬክ።",
    2200, 10, "#f1e1dc", "Addis Ababa only", ["1606983340126-99ab4feaa64a"]),
  p(14, "treats", "Chocolate Mousse Cake", "የቸኮሌት ሙስ ኬክ",
    "Layers of rich mousse and ganache for a big celebration.",
    "ለትልቅ በዓል የተደራረበ የቸኮሌት ሙስ እና ጋናሽ ኬክ።",
    2500, 8, "#ebdcd3", "Addis Ababa only", ["1602351447937-745cb720612f"]),
  p(15, "treats", "Cupcake Half-Dozen", "ስድስት ካፕኬኮች",
    "Six frosted cupcakes, each one a little different.",
    "እያንዳንዳቸው ትንሽ የሚለያዩ ስድስት ያጌጡ ካፕኬኮች።",
    1300, 16, "#f4e5e8", "Addis Ababa only", ["1771016833998-358dc4cab681"]),

  // Habesha clothing
  p(16, "habesha-clothing", "Embroidered Habesha Kemis", "ጥልፍ ያለው የሀበሻ ቀሚስ",
    "Hand-woven cotton dress with an embroidered tibeb front. Message us for custom sizing.",
    "ፊቱ ላይ የጥበብ ጥልፍ ያለው በእጅ የተሸመነ የጥጥ ቀሚስ። ለልዩ ልኬት ያግኙን።",
    9500, 10, "#ece6db", "Handmade", ["1756137842351-08daa88ae187", "1756137842441-5a0b1e34631b"],
    { sizes: ["S", "M", "L", "XL"] }),
  p(17, "habesha-clothing", "Ivory Silk Shawl", "የሐር ሻሽ",
    "A soft, flowing shawl for church days, weddings and holidays.",
    "ለቤተ ክርስቲያን፣ ለሠርግ እና ለበዓል የሚሆን ለስላሳ ሻሽ።",
    1400, 20, "#f1eee6", null, ["1606259458027-54d2a728b6ab"]),
  p(18, "habesha-clothing", "Tibeb Pattern Scarf", "የጥበብ ጥለት ሻርፕ",
    "A light woven scarf with a bright patterned border.",
    "ደማቅ ጥለት ያለው ጠርዝ የተሸመነ ቀላል ሻርፕ።",
    900, 22, "#efe6d6", "Handmade", ["1760727467162-084a855a70f7"],
    { colors: [["Ivory", "#efe8d8"], ["Saffron", "#d9a62e"]] }),

  // Jewelry
  p(19, "jewelry", "Silver Cross Pendant", "የብር መስቀል ሐብል",
    "A cross pendant on a fine chain, a blessing to wear every day.",
    "በቀጭን ሰንሰለት ላይ ያለ መስቀል፣ በየቀኑ የሚለበስ በረከት።",
    2800, 15, "#e8e9e6", "Bestseller", ["1611012844392-f4f96c7fd052"]),
  p(20, "jewelry", "Silver Heart Necklace", "የብር ልብ ሐብል",
    "A small heart pendant for the person who has yours.",
    "ልብዎን ለያዘው ሰው ትንሽ የልብ ቅርጽ ሐብል።",
    2200, 18, "#f0e6e6", null, ["1588444968576-f8fe92ce56fd"]),
  p(21, "jewelry", "Gold Twist Hoops", "የወርቅ ቀለም ጉትቻ",
    "Gold-plated twisted hoop earrings for every day.",
    "ለየቀኑ የሚሆን በወርቅ የተለበጠ ጠመዝማዛ ጉትቻ።",
    3900, 12, "#f1ead9", null, ["1617038220319-276d3cfab638"]),
  p(22, "jewelry", "Beaded Bracelet", "የዶቃ አምባር",
    "Silver and wooden beads on a stretch cord.",
    "በሚለጠጥ ገመድ ላይ የተሰኩ የብር እና የእንጨት ዶቃዎች።",
    650, 30, "#ebe3d9", "Handmade", ["1629224316810-9d8805b95e76"]),
  p(23, "jewelry", "Turquoise Jewellery Set", "የቱርኩዝ ጌጣጌጥ ስብስብ",
    "A matching necklace and earrings with turquoise stones.",
    "የቱርኩዝ ድንጋይ ያላቸው ተመሳሳይ ሐብል እና ጉትቻ።",
    3200, 10, "#e1ebe8", null, ["1714734071000-5546c90735cd"]),

  // For him
  p(24, "for-him", "Leather Bifold Wallet", "የቆዳ የኪስ ቦርሳ",
    "Full-grain leather that only gets better with age.",
    "በጊዜ ብዛት ይበልጥ የሚያምር ሙሉ ቆዳ።",
    1900, 20, "#ebe1d6", null, ["1624538000860-24716b9050f2"],
    { colors: [["Brown", "#7a4a2a"], ["Black", "#26231f"]] }),
  p(25, "for-him", "Classic Leather-Strap Watch", "የቆዳ ማሰሪያ ያለው ሰዓት",
    "A chronograph watch on a brown leather strap.",
    "ቡናማ የቆዳ ማሰሪያ ያለው ክሮኖግራፍ ሰዓት።",
    5500, 8, "#e6e3dd", null, ["1524805444758-089113d48a6d"]),
  p(26, "for-him", "Leather Card Holder", "የቆዳ ካርድ መያዣ",
    "Slim enough for a front pocket.",
    "በፊት ኪስ ውስጥ የሚገባ ቀጭን መያዣ።",
    950, 25, "#ece2d5", "New", ["1614330316567-11d8e572db16"]),
  p(27, "for-him", "Amber Wood Cologne", "የአምበር እንጨት ሽቶ",
    "A warm, woody scent in a black and gold bottle, 100 ml.",
    "በጥቁር እና ወርቃማ ጠርሙስ ውስጥ ሞቅ ያለ የእንጨት መዓዛ፣ 100 ሚሊ።",
    3400, 14, "#e5e2dc", null, ["1594035910387-fea47794261f"]),

  // Beauty & self-care
  p(28, "beauty-self-care", "Clear Bloom Perfume", "የአበባ መዓዛ ሽቶ",
    "A fresh floral eau de parfum, 50 ml.",
    "አዲስ የአበባ መዓዛ ያለው ሽቶ፣ 50 ሚሊ።",
    3200, 14, "#eeeae6", null, ["1761659760494-32b921a2449f"]),
  p(29, "beauty-self-care", "Handmade Soap Trio", "ሦስት በእጅ የተሰሩ ሳሙናዎች",
    "Three natural soap bars with plant oils and dried petals.",
    "የተክል ዘይት እና የደረቁ የአበባ ቅጠሎች ያሏቸው ሦስት የተፈጥሮ ሳሙናዎች።",
    750, 30, "#eef0e6", "Handmade", ["1781080922537-7d5338f96e95"]),
  p(30, "beauty-self-care", "Self-Care Basket", "የራስ እንክብካቤ ቅርጫት",
    "Lotion, bath salts and little treats in a woven basket.",
    "በተሸመነ ቅርጫት ውስጥ ቅባት፣ የመታጠቢያ ጨው እና ትናንሽ ስጦታዎች።",
    2900, 10, "#f1e7dd", null, ["1557492993-01989e8ed6d7"]),
  p(31, "beauty-self-care", "Glow Mini Set", "የፍካት ትንሽ ስብስብ",
    "A travel-size perfume and two small face creams.",
    "የጉዞ መጠን ያለው ሽቶ እና ሁለት ትናንሽ የፊት ክሬሞች።",
    1600, 18, "#f4ecd2", "New", ["1622618991746-fe6004db3a47"]),

  // For the home
  p(32, "for-the-home", "Woven Market Basket", "የተሸመነ ቅርጫት",
    "A colourful hand-woven basket for bread, fruit or keepsakes.",
    "ለዳቦ፣ ለፍራፍሬ ወይም ለማስታወሻ የሚሆን በእጅ የተሸመነ ባለቀለም ቅርጫት።",
    1800, 12, "#efe4d2", "Handmade", ["1761416182901-b4fae3717e70"]),
  p(33, "for-the-home", "Amber Jar Candle", "የአምበር ብርጭቆ ሻማ",
    "A slow-burning candle in an amber glass jar.",
    "በአምበር ብርጭቆ ውስጥ በእርጋታ የሚነድ ሻማ።",
    950, 26, "#efe2d0", null, ["1612293905607-b003de9e54fb"]),
  p(34, "for-the-home", "Woven Storage Baskets", "የማስቀመጫ ቅርጫቶች",
    "A pair of natural baskets for a tidy, warm home.",
    "ለተስተካከለ እና ሞቅ ላለ ቤት ሁለት የተፈጥሮ ቅርጫቶች።",
    1500, 14, "#ece5d8", null, ["1601330862030-1e08c703ac04"]),
  p(35, "for-the-home", "White Pillar Candles", "ነጭ ሻማዎች",
    "Three white pillar candles for calm evenings.",
    "ለተረጋጋ ምሽት ሦስት ነጭ ሻማዎች።",
    1100, 20, "#e7ebe4", null, ["1613068431228-8cb6a1e92573"]),

  // Little keepsakes
  p(36, "little-keepsakes", "Wooden Photo Frame", "የእንጨት ፎቶ ፍሬም",
    "Frame a favourite moment together.",
    "የሚወዱትን የአብሮነት ጊዜ በፍሬም ያስቀምጡ።",
    700, 30, "#ece6dc", null, ["1508004680771-708b02aabdc0"]),
  p(37, "little-keepsakes", "Wooden Memory Box", "የእንጨት ማስታወሻ ሳጥን",
    "A keepsake box for letters, tickets and little treasures.",
    "ለደብዳቤዎች፣ ለትኬቶች እና ለትናንሽ ውድ ነገሮች ማስቀመጫ ሳጥን።",
    1200, 16, "#ebe2d4", "Handmade", ["1497700003451-e1df943a194b"]),

  // For kids
  p(38, "for-kids", "Cuddly Teddy Bear", "ለስላሳ ቴዲ ድብ",
    "A soft brown bear with a red bow.",
    "ቀይ ሪቫን ያለው ለስላሳ ቡናማ ድብ።",
    1200, 24, "#f1e3d8", "Bestseller", ["1556012018-50c5c0da73bf"]),
  p(39, "for-kids", "Big Hug Bear", "ትልቁ የእቅፍ ድብ",
    "A giant teddy for the biggest hugs.",
    "ለትልቅ እቅፍ የሚሆን ግዙፍ ቴዲ ድብ።",
    2600, 8, "#efe2da", null, ["1765071842406-e77cb64c3269"]),
  p(40, "for-kids", "Wooden Alphabet Train", "የእንጨት ፊደል ባቡር",
    "Letters on wheels for little learners.",
    "ለትናንሽ ተማሪዎች በጎማ ላይ ያሉ ፊደላት።",
    1100, 15, "#e8ece0", null, ["1769072385024-c962e061c523"]),
  p(41, "for-kids", "Wooden Elephant Trio", "ሦስት የእንጨት ዝሆኖች",
    "Three hand-carved elephants to play with or display.",
    "ለጨዋታ ወይም ለጌጥ በእጅ የተቀረጹ ሦስት ዝሆኖች።",
    850, 18, "#f3ebcf", "Handmade", ["1703581698778-2224c729135b"]),
  p(42, "for-kids", "Building Blocks Basket", "የመገንቢያ ብሎኮች ቅርጫት",
    "Colourful wooden blocks in a basket, for hours of building.",
    "ለሰዓታት ለመገንባት በቅርጫት ውስጥ ያሉ ባለቀለም የእንጨት ብሎኮች።",
    1400, 14, "#e4e9e6", "New", ["1777351396220-9a3801de44df"]),

  // Gift hampers
  p(43, "gift-hampers", "Breakfast in Bed Basket", "የአልጋ ላይ ቁርስ ቅርጫት",
    "Pastries, jam, juice and flowers for a slow morning.",
    "ለተረጋጋ ጠዋት ኬኮች፣ ማርማላታ፣ ጭማቂ እና አበቦች።",
    3800, 8, "#f2e7d8", "Addis Ababa only", ["1773450970904-33e29acd047e"]),
  p(44, "gift-hampers", "Fresh Fruit Basket", "የትኩስ ፍራፍሬ ቅርጫት",
    "Seasonal fruit, hand-picked and beautifully arranged.",
    "በጥንቃቄ የተመረጡ እና በውበት የተደረደሩ የወቅቱ ፍራፍሬዎች።",
    2200, 12, "#eaf0dc", "Addis Ababa only", ["1773823307113-2dcc3609aa79"]),
  p(45, "gift-hampers", "Book & Candle Gift Box", "የመጽሐፍ እና የሻማ ስጦታ ሳጥን",
    "A good book, a candle and a ribbon: a quiet evening, gift-wrapped.",
    "ጥሩ መጽሐፍ፣ ሻማ እና ሪቫን፦ በስጦታ የተጠቀለለ ጸጥ ያለ ምሽት።",
    2400, 12, "#ede4d6", null, ["1769286145156-70a40fff80ec"]),
  p(46, "gift-hampers", "Holiday Feast Crate", "የበዓል ድግስ ሳጥን",
    "Treats, flowers and a drink to share for Genna, Fasika or Eid.",
    "ለገና፣ ለፋሲካ ወይም ለዒድ የሚካፈሉት ጣፋጮች፣ አበቦች እና መጠጥ።",
    5500, 6, "#efe3d0", "Holiday pick", ["1773450970959-cef81e9b1053"]),
];

// ---------- Output ----------

const id = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sql = (value) => (value === null || value === undefined ? "NULL" : `'${String(value).replace(/'/g, "''")}'`);
const image = (photo, width) => `https://images.unsplash.com/photo-${photo}?auto=format&fit=crop&w=${width}&q=85`;

function writeSql() {
  const lines = [
    "-- GENERATED by scripts/gift-catalog.mjs. Edit that script, not this file.",
    "-- Adds the gift catalogue (categories and products). Safe to run more than once:",
    "-- existing rows are left as they are.",
    "BEGIN;",
    "",
    "INSERT INTO categories (name, slug) VALUES",
    categories.map((c) => `  (${sql(c.name)}, ${sql(c.slug)})`).join(",\n"),
    "ON CONFLICT (slug) DO NOTHING;",
    "",
    "INSERT INTO products",
    "  (id, category_id, name, description, price, stock_quantity, background_color, tag)",
    "SELECT seed.id::uuid, categories.id, seed.name, seed.description, seed.price,",
    "       seed.stock_quantity, seed.background_color, seed.tag",
    "  FROM (VALUES",
    products.map((item) => `    (${sql(id(item.n))}, ${sql(item.category)}, ${sql(item.name)}, ${sql(item.description)}, ${item.price.toFixed(2)}, ${item.stock}, ${sql(item.color)}, ${sql(item.tag)})`).join(",\n"),
    "  ) AS seed(id, category_slug, name, description, price, stock_quantity, background_color, tag)",
    "  JOIN categories ON categories.slug = seed.category_slug",
    "ON CONFLICT (id) DO NOTHING;",
    "",
    "INSERT INTO product_images (product_id, image_url, position, is_primary)",
    "SELECT seed.product_id::uuid, seed.image_url, seed.position, seed.position = 0",
    "  FROM (VALUES",
    products.flatMap((item) => item.images.map((photo, position) =>
      `    (${sql(id(item.n))}, ${sql(image(photo, position === 0 ? 800 : 1000))}, ${position})`)).join(",\n"),
    "  ) AS seed(product_id, image_url, position)",
    " WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_images.product_id = seed.product_id::uuid AND product_images.position = seed.position)",
    "ON CONFLICT DO NOTHING;",
    "",
  ];
  const colors = products.flatMap((item) => (item.colors || []).map(([name, hex], position) => `    (${sql(id(item.n))}, ${sql(name)}, ${sql(hex)}, ${position})`));
  if (colors.length) lines.push(
    "INSERT INTO product_color_options (product_id, name, swatch_hex, position)",
    "SELECT seed.product_id::uuid, seed.name, seed.swatch_hex, seed.position",
    "  FROM (VALUES",
    colors.join(",\n"),
    "  ) AS seed(product_id, name, swatch_hex, position)",
    "ON CONFLICT (product_id, name) DO NOTHING;",
    "",
  );
  const sizes = products.flatMap((item) => (item.sizes || []).map((name, position) => `    (${sql(id(item.n))}, ${sql(name)}, ${position})`));
  if (sizes.length) lines.push(
    "INSERT INTO product_size_options (product_id, name, position)",
    "SELECT seed.product_id::uuid, seed.name, seed.position",
    "  FROM (VALUES",
    sizes.join(",\n"),
    "  ) AS seed(product_id, name, position)",
    "ON CONFLICT (product_id, name) DO NOTHING;",
    "",
  );
  lines.push("COMMIT;", "");
  writeFileSync(new URL("database/seed-gift-catalog.sql", `file:///${root.replace(/\\/g, "/")}`), lines.join("\n"));
}

function writeTranslations() {
  const entries = [
    ...categories.map((c) => [c.name, c.am]),
    ...Object.entries(tags),
    ...Object.entries(options),
    ...products.flatMap((item) => [[item.name, item.am], [item.description, item.descriptionAm]]),
  ];
  const body = entries.map(([en, amText]) => `  ${JSON.stringify(en)}: ${JSON.stringify(amText)},`).join("\n");
  writeFileSync(new URL("app/lib/i18n/am-catalog.ts", `file:///${root.replace(/\\/g, "/")}`), [
    "// GENERATED by scripts/gift-catalog.mjs. Edit that script, not this file.",
    "// Amharic for the gift catalogue: categories, labels, options, product names and descriptions.",
    "export const amCatalog: Record<string, string> = {",
    body,
    "};",
    "",
  ].join("\n"));
}

writeSql();
writeTranslations();
console.log(`${categories.length} categories, ${products.length} products, ${products.reduce((sum, item) => sum + item.images.length, 0)} photos`);
