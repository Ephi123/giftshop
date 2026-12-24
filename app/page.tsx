"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { QRCodeSVG } from "qrcode.react";
import { qrLogo } from "./components/qrLogo";
import { translator } from "./lib/i18n";
import HeroBestSellers from "./components/HeroBestSellers";
import type { GiftRecord } from "./lib/gifts";
import HomeSales from "./components/HomeSales";
import SaleSlides from "./components/SaleSlides";
import SiteHeader from "./components/SiteHeader";
import MessageRecorder from "./components/MessageRecorder";
import { usePreferences, LookWords } from "./components/Preferences";
import { usePricing } from "./lib/usePricing";
import { isLocalBuyer, paymentFee, paymentMethodNames, type PaymentMethod } from "./lib/paymentMethods";
import CheckoutCodes from "./components/CheckoutCodes";
import { type BagLine, type DealerCheck, type PromoCheck, promoDiscount } from "./lib/dealers";
import { DEFAULT_WORD_CARDS, isWordCard, type WordCard } from "./lib/wordCards";
import { categoryName, isMusicCard, musicAudioUrl, plainLyrics, type MusicCard, type MusicCategory } from "./lib/musicCards";
import ProductCard from "./components/ProductCard";
import ProductMedia from "./components/ProductMedia";
import SellersSection from "./components/Sellers";
import { RegularPrice } from "./components/SalePrice";
import SongPlayer, { SongPhoto } from "./components/SongPlayer";
import SongChooser from "./components/SongChooser";
import SongSuggestions, { noteReadyForSongs } from "./components/SongSuggestions";
import SongSuggestPopup from "./components/SongSuggestPopup";
import { CharacterCount, FieldError, FieldHint, SubmitButton, readApiError, useFormValidation } from "./components/form";
import { limits, validateDelivery, validateGiftMessage } from "./lib/validation";
import {
  cartStorageKey,
  addProductToCart,
  defaultProductOptions,
  formatPrice,
  getProductStock,
  productImageForOptions,
  ProductStockLimitError,
  readCart,
  sortProductsByNewest,
  priceFor,
  roomInBag,
} from "./lib/shop";
import type { CartState, CustomerAccount, DeliveryAddress, DeliveryTextField, Product } from "./lib/shop";
import LocationPicker, { type FoundAddress, type MapPoint } from "./components/LocationPicker";
import type { PlaceGuess } from "./lib/placeHelp";
import { formatQuantity, lineTotal, priceUnitLabel, quantityStep, roundQuantity, soldByAmount } from "./lib/units";
import { describeSale, isPublicSale, type PublicSale } from "./lib/holidaySale";
import { saleLook } from "./lib/saleTemplates";
import { isShippingRates, parcelSizes, quoteShipping, rateFor, shippingNeedsPin, type ShippingItem, type ShippingRates } from "./lib/shipping";
import type { ShopFees } from "./lib/shopOwners";
import GiftFinder from "./components/GiftFinder";
import DateField from "./components/DateField";
import PackagesSection from "./components/PackagesSection";
import ServicesSection from "./components/ServicesSection";
import { checkOrderPlace, cityAt, findCity, type DeliveryCity } from "./lib/deliveryCities";
import { showMoment } from "./lib/ethiopianCalendar";
import { checkLook, homeImageSlots, type HomeImageSlot, type HomeLook, lookCss, type LookPreviewMessage, lookTranslator } from "./lib/homeLook";
import { bookingStorageKey, bookingTime, checkBookingTime, ethiopiaTime, readBookingDraft, type Service, type ServiceBookingDraft } from "./lib/services";
import { NearMeBar, useNearMe } from "./components/NearMe";
import { rideClassHints, rideClassNames, rideFare, type RideClass, type RideOffer } from "./lib/rides";
import { checkKeepsakeTiers, keepsakeFee, type KeepsakeTier } from "./lib/keepsake";
import { checkSpendDiscount, nextSpendStep, spendDiscountFor, spendStepFor, type SpendDiscount } from "./lib/spendDiscount";
import { addToPackageCart, packageCartStorageKey, packageOrderRequest, readPackageCart, repricePackageCart, savePackageCart, type PackageCartEntry, type ShopPackage } from "./lib/packages";
import SiteFooter from "./components/SiteFooter";
import UpcomingDate from "./components/UpcomingDate";
import InviteWelcome from "./components/InviteWelcome";

const emptyDelivery: DeliveryAddress = {
  recipientName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "Addis Ababa",
  region: "",
  postalCode: "",
  country: "Ethiopia",
};

function unlockPreset(kind: "soon" | "tomorrow" | "weekend"): string {
  const date = new Date();
  if (kind === "soon") return localDateTimeValue(new Date(date.getTime() + 10 * 60_000));
  if (kind === "tomorrow") {
    date.setDate(date.getDate() + 1);
    date.setHours(9, 0, 0, 0);
    return localDateTimeValue(date);
  }
  const daysToSaturday = (6 - date.getDay() + 7) % 7 || 7;
  date.setDate(date.getDate() + daysToSaturday);
  date.setHours(10, 0, 0, 0);
  return localDateTimeValue(date);
}

/** The city list's choice for a town outside the delivery cities (customers abroad only). */
const otherTownValue = "__other_town";

const PRODUCTS_PER_PAGE = 12;

// Price filter on the shop, in birr (shown in the buyer's currency).
const PRICE_BANDS = [
  { key: "any", min: 0, max: Infinity },
  { key: "under-1000", min: 0, max: 1000 },
  { key: "1000-2500", min: 1000, max: 2500 },
  { key: "2500-5000", min: 2500, max: 5000 },
  { key: "over-5000", min: 5000, max: Infinity },
] as const;
type PriceBandKey = (typeof PRICE_BANDS)[number]["key"];

// Order of the category chips. Categories added later in Admin come after these, A–Z.
const CATEGORY_ORDER = [
  "Flowers", "Coffee & ceremony", "Treats", "Habesha clothing", "Jewelry", "For him",
  "Beauty & self-care", "For the home", "Little keepsakes", "For kids", "Gift hampers",
];
const categoryRank = (category: string) => {
  const rank = CATEGORY_ORDER.indexOf(category);
  return rank === -1 ? CATEGORY_ORDER.length : rank;
};

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function localDateTimeValue(date: Date) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 16);
}

export default function Home() {
  const { data: session } = useSession();
  const { t: builtInT, lang, calendar } = usePreferences();
  // The event look chosen in Admin → Home page (words, pictures, colours), or null for the built-in
  // one. Inside Admin's preview frame, the look being edited is sent here instead (not saved).
  const [look, setLook] = useState<HomeLook | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const t = useMemo(() => lookTranslator(builtInT, look?.texts, lang), [builtInT, look, lang]);
  const lookImage = (slot: HomeImageSlot) => look?.images[slot]?.url || homeImageSlots.find((item) => item.id === slot)!.fallback;
  const lookImageAlt = (slot: HomeImageSlot, builtIn: string) => {
    const chosen = look?.images[slot];
    return chosen ? (lang === "am" && chosen.alt.am) || chosen.alt.en : builtIn;
  };
  useEffect(() => {
    const inPreview = window.parent !== window && new URL(window.location.href).searchParams.get("look-preview") === "1";
    if (!inPreview) {
      fetch("/api/home-look", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((value: { look?: unknown } | null) => { if (value?.look) { const checked = checkLook(value.look); if ("look" in checked) setLook(checked.look); } })
        .catch(() => undefined);
      return;
    }
    setPreviewing(true);
    const listen = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const message = event.data as Partial<LookPreviewMessage>;
      if (message?.type !== "mesob-home-look") return;
      const checked = checkLook(message.look);
      if ("look" in checked) setLook(checked.look);
    };
    window.addEventListener("message", listen);
    window.parent.postMessage({ type: "mesob-home-look-ready" }, window.location.origin);
    return () => window.removeEventListener("message", listen);
  }, []);
  const [products, setProducts] = useState<Product[]>([]);
  const [activeCategory, setActiveCategory] = useState("Everything");
  const [onlySale, setOnlySale] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [priceBand, setPriceBand] = useState<PriceBandKey>("any");
  const [sortOrder, setSortOrder] = useState<"newest" | "price-asc" | "price-desc">("newest");
  const [shownCount, setShownCount] = useState(PRODUCTS_PER_PAGE);
  const [cart, setCart] = useState<CartState>({});
  // The newest bag, for two gifts added quickly one after the other.
  const latestCart = useRef(cart);
  useEffect(() => { latestCart.current = cart; }, [cart]);
  // Packages in the bag (admin packages and the customer's own), kept beside the products.
  const [packageCart, setPackageCart] = useState<PackageCartEntry[]>([]);
  // A service chosen on its own page; any products in the bag (only ones its owner offers) go with it.
  const [booking, setBooking] = useState<ServiceBookingDraft | null>(null);
  const [textRecipient, setTextRecipient] = useState(true);
  // A ride to the booked service: the classes on offer, the one chosen ("" none) and whether home too.
  const [rideOffers, setRideOffers] = useState<RideOffer[]>([]);
  const [rideClass, setRideClass] = useState<RideClass | "">("");
  const [rideHome, setRideHome] = useState(false);
  const bookingId = booking?.service.id ?? "";
  useEffect(() => {
    if (!bookingId) return;
    void fetch("/api/rides/classes", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<RideOffer[]> : []))
      .then((offers) => setRideOffers(Array.isArray(offers) ? offers : []))
      .catch(() => setRideOffers([]));
  }, [bookingId]);
  const [cartOpen, setCartOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const closeFinder = useCallback(() => setFinderOpen(false), []);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [note, setNote] = useState("");
  const [unlockAt, setUnlockAt] = useState(() => {
    const soon = new Date(Date.now() + 5 * 60_000);
    return localDateTimeValue(soon);
  });
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaData, setMediaData] = useState("");
  const { pricing, price, rateNote } = usePricing();
  const [gift, setGift] = useState<GiftRecord | null>(null);
  const [checkoutGift, setCheckoutGift] = useState<GiftRecord | null>(null);
  const [delivery, setDelivery] = useState<DeliveryAddress>(emptyDelivery);
  const [checkoutError, setCheckoutError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  // Payo or Chapa (in Ethiopia); null: the first way this customer can pay.
  const [payWith, setPayWith] = useState<PaymentMethod | null>(null);
  const [promo, setPromo] = useState<PromoCheck | null>(null);
  const [dealer, setDealer] = useState<DealerCheck | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [mediaPreview, setMediaPreview] = useState("");
  const [notifyRecipient, setNotifyRecipient] = useState(true);
  // Products bought for themselves rather than as a gift (a service asks this itself).
  const [orderForSelf, setOrderForSelf] = useState(false);
  // The holiday sale running today, or announced for later.
  const [sale, setSale] = useState<PublicSale | null>(null);
  // The admin's shipping prices; null until loaded.
  const [shippingRates, setShippingRates] = useState<ShippingRates | null>(null);
  // Charges loaded for checkout: the QR keepsake's steps (the old service charge bands are no longer charged).
  const [chargeBands, setChargeBands] = useState<{ products: ShopFees; services: ShopFees; keepsake: KeepsakeTier[]; spend: SpendDiscount | null } | null>(null);
  // With a service, any products are brought there; only the recipient's name and phone are asked.
  const orderDelivery: DeliveryAddress = useMemo(() => (booking ? {
    ...delivery, addressLine1: booking.service.addressLine1, addressLine2: "", city: booking.service.city, region: booking.service.region,
    postalCode: "", country: emptyDelivery.country, latitude: booking.service.latitude, longitude: booking.service.longitude,
  } : delivery), [delivery, booking]);
  // Where Mesob delivers now; null until loaded (the server checks again).
  const [cities, setCities] = useState<DeliveryCity[] | null>(null);
  // Customers abroad may also send to a town outside the delivery cities, priced by the km.
  const abroad = Boolean(pricing.country && pricing.country !== "ET");
  const [otherTown, setOtherTown] = useState(false);
  const elsewhere = abroad && otherTown && !(cities && findCity(cities, delivery.city));
  const place = !booking && cities?.length ? checkOrderPlace(cities, delivery.city, typeof delivery.latitude === "number" && typeof delivery.longitude === "number"
    ? { latitude: delivery.latitude, longitude: delivery.longitude } : null, abroad) : null;
  const placeProblem = place && "error" in place ? place : null;
  // The only city there is needs no choosing.
  useEffect(() => {
    if (cities?.length === 1 && !otherTown && !findCity(cities, delivery.city)) setDelivery((current) => ({ ...current, city: cities[0].name }));
  }, [cities, delivery.city, otherTown]);
  const deliveryForm = useFormValidation(orderDelivery, validateDelivery);
  // A song picked from the music cards; with one, the recording is optional.
  const [selectedSong, setSelectedSong] = useState<MusicCard | null>(null);
  // The song pop-up over the message window: asking first, or straight to the songs.
  const [songChooser, setSongChooser] = useState<"ask" | "pick" | null>(null);
  // The note the "songs that fit your note" pop-up is open for, and the last note it was offered for.
  const [songSuggestNote, setSongSuggestNote] = useState<string | null>(null);
  const offeredSongsFor = useRef("");
  const giftForm = useFormValidation(
    { note, unlockAt, media: mediaFile ? { type: mediaFile.type, size: mediaFile.size } : null, song: selectedSong?.id || "" },
    ({ song, ...values }) => validateGiftMessage({
      ...values,
      requireMedia: !song,
      unlockAt: values.unlockAt ? new Date(values.unlockAt).toISOString() : "",
    }),
  );
  const customer: CustomerAccount | null = session?.user?.id && session.user.phoneVerified
    ? {
        id: session.user.id,
        name: session.user.name || "Mesob customer",
        ...(session.user.email ? { email: session.user.email } : {}),
        ...(session.user.phone ? { phone: session.user.phone } : {}),
        provider: session.user.email ? "google" : "phone",
      }
    : null;

  // The QR on the "little note" photo points at this site's scan page.
  const [siteOrigin, setSiteOrigin] = useState("");
  useEffect(() => setSiteOrigin(window.location.origin), []);

  // Word cards from Admin → Word cards. If they can't be loaded, show the
  // starting cards so the section still works.
  const [wordCards, setWordCards] = useState<WordCard[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/word-cards", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("unavailable"))))
      .then((result: unknown) => { if (!cancelled) setWordCards(Array.isArray(result) ? result.filter(isWordCard) : []); })
      .catch(() => {
        if (!cancelled) setWordCards(DEFAULT_WORD_CARDS.map((card, index) => ({ ...card, id: `default-${index}`, sortOrder: index })));
      });
    return () => { cancelled = true; };
  }, []);

  // Songs from Admin → Music cards, in the categories written there.
  const [musicCards, setMusicCards] = useState<MusicCard[]>([]);
  const [songCategory, setSongCategory] = useState("all");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/music-cards", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("unavailable"))))
      .then((result: unknown) => { if (!cancelled) setMusicCards(Array.isArray(result) ? result.filter(isMusicCard) : []); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  const songCategories = useMemo(() => {
    const seen = new Map<string, MusicCategory>();
    for (const song of musicCards) if (song.category && !seen.has(song.category.id)) seen.set(song.category.id, song.category);
    return [...seen.values()].sort((a, b) => a.order - b.order);
  }, [musicCards]);
  const shownSongs = songCategory === "all"
    ? musicCards
    : musicCards.filter((song) => (song.category?.id || "other") === songCategory);
  // Words from a card or a song may be swapped for another's; the customer's own words stay.
  const presetNotes = useMemo(
    () => new Set([...wordCards.map((card) => card.note), ...musicCards.map((song) => song.note)].filter(Boolean)),
    [wordCards, musicCards],
  );

  // Once the note is written, offer songs that fit it (once per note, and not when one is chosen).
  function offerSongsFor(text: string) {
    const words = text.trim();
    if (!musicCards.length || selectedSong || !noteReadyForSongs(words) || offeredSongsFor.current === words) return;
    offeredSongsFor.current = words;
    setSongChooser(null);
    setSongSuggestNote(words);
  }

  function chooseSong(song: MusicCard | null) {
    setSelectedSong(song);
    if (song?.note && (!note.trim() || presetNotes.has(note.trim()))) setNote(song.note);
  }

  useEffect(() => {
    try {
      setCart(readCart());
      setPackageCart(readPackageCart());
      setBooking(readBookingDraft());
    } catch {
      setNotice(t("Saved cart data couldn't be loaded in this browser."));
    }

    void fetch("/api/products")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("The gift catalog couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The gift catalog response was invalid.");
        setProducts(result as Product[]);
      })
      .catch(() => setNotice(t("The gift catalog couldn't be loaded. Please try again later.")))
      .finally(() => setCatalogLoading(false));

    void fetch("/api/holiday-sale", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: unknown) => { if (isPublicSale(value)) setSale(value); })
      .catch(() => undefined);

    const url = new URL(window.location.href);
    if (url.searchParams.get("sale") === "1") setOnlySale(true);
    if (url.searchParams.get("checkout") === "1") setCartOpen(true);
    if (url.searchParams.get("bag") === "1") setCartOpen(true);
    const onStorage = (event: StorageEvent) => {
      try {
        if (event.key === cartStorageKey) setCart(readCart());
        if (event.key === packageCartStorageKey) setPackageCart(readPackageCart());
        if (event.key === bookingStorageKey) setBooking(readBookingDraft());
      } catch {
        setNotice(t("Cart data changed but couldn't be read."));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!mediaFile) {
      setMediaPreview("");
      return;
    }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (composerOpen) closeComposer();
      else if (checkoutOpen) closeCheckout();
      else if (cartOpen) setCartOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const locked = cartOpen || checkoutOpen || composerOpen;
    document.body.style.overflow = locked ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [cartOpen, checkoutOpen, composerOpen]);

  // Search matches the English and the Amharic words, whichever language is shown.
  const amharic = useMemo(() => translator("am"), []);
  const searchText = useMemo(() => new Map(products.map((product) => [product.id, [
    product.name, product.description, product.category, product.tag || "",
    amharic(product.name), amharic(product.description), amharic(product.category), product.tag ? amharic(product.tag) : "",
  ].join(" ").toLowerCase()])), [products, amharic]);
  const saleProducts = products.filter((product) => product.regularPrice && getProductStock(product) > 0);
  const anyOnSale = saleProducts.length > 0;
  // The wish and the slides replace the line at the top while the sale is on.
  const showSaleSlides = Boolean(sale?.running);
  // After the sale ends the filter goes away, and everything shows again.
  const saleOnly = onlySale && anyOnSale;
  const searchWords = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = searchWords.length > 0 || priceBand !== "any" || saleOnly || activeCategory !== "Everything";
  const near = useNearMe();
  const nearRank = (product: Product) => !near || !product.sellerId ? 1 : product.sellerCityId === near.cityId ? 0 : 2;
  const visibleProducts = useMemo(
    () => {
      const band = PRICE_BANDS.find((option) => option.key === priceBand) ?? PRICE_BANDS[0];
      const matching = sortProductsByNewest(products.filter((product) =>
        getProductStock(product) > 0 &&
        (activeCategory === "Everything" || product.category === activeCategory) &&
        (!saleOnly || product.regularPrice !== undefined) &&
        product.price >= band.min && product.price < band.max &&
        searchWords.every((word) => searchText.get(product.id)?.includes(word)),
      ));
      if (sortOrder === "price-asc") return matching.sort((a, b) => a.price - b.price);
      if (sortOrder === "price-desc") return matching.sort((a, b) => b.price - a.price);
      // Shops in the customer's city first; the rest still show after.
      return near ? matching.sort((a, b) => nearRank(a) - nearRank(b)) : matching;
    },
    // searchWords is derived from searchQuery; nearRank from near.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCategory, saleOnly, products, searchQuery, priceBand, sortOrder, searchText, near],
  );
  const categories = [
    "Everything",
    ...Array.from(new Set(
      (saleOnly ? saleProducts : products.filter((product) => getProductStock(product) > 0)).map((product) => product.category),
    )).sort((a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b)),
  ];
  const shownProducts = visibleProducts.slice(0, shownCount);

  function chooseCategory(category: string) {
    setActiveCategory(category);
    setShownCount(PRODUCTS_PER_PAGE);
  }

  /** Only what is on sale, or everything again. Works together with the other filters. */
  function showOnlySale(only: boolean) {
    setOnlySale(only);
    setShownCount(PRODUCTS_PER_PAGE);
    // A category with nothing on sale has no button then.
    if (only && !saleProducts.some((product) => product.category === activeCategory)) setActiveCategory("Everything");
  }

  function clearFilters() {
    setOnlySale(false);
    setSearchQuery("");
    setPriceBand("any");
    setSortOrder("newest");
    chooseCategory("Everything");
  }

  const cartItems = Object.entries(cart).flatMap(([key, line]) => {
    const product = products.find((item) => item.id === line.productId);
    return product ? [{ key, line, product }] : [];
  });
  // A kg line (e.g. 2.5 kg of tef) counts as one item in the bag badge.
  const cartCount = cartItems.reduce((sum, item) => sum + (soldByAmount(item.product) ? 1 : item.line.quantity), 0)
    + packageCart.reduce((sum, entry) => sum + entry.quantity, 0) + (booking ? 1 : 0);
  const cartTotal = Math.round((cartItems.reduce(
    (sum, item) => sum + lineTotal(priceFor(item.product, item.line.options), item.line.quantity),
    0,
  ) + packageCart.reduce((sum, entry) => sum + lineTotal(entry.price, entry.quantity), 0) + (booking?.service.price ?? 0)) * 100) / 100;
  const deliveryPin: MapPoint | null = typeof orderDelivery.latitude === "number" && typeof orderDelivery.longitude === "number"
    ? { latitude: orderDelivery.latitude, longitude: orderDelivery.longitude }
    : null;
  // null while the prices load or the delivery spot still has to be pinned.
  // Only a service: nothing to bring, so no shipping.
  const serviceOnly = Boolean(booking) && cartItems.length === 0 && packageCart.length === 0;
  // Each thing's size, from its shop's city (Mesob's own: from the shop); the order pays the highest.
  const cityPoint = (cityId: string | undefined) => {
    const city = cityId && cities ? cities.find((item) => item.id === cityId) : undefined;
    return city ? { latitude: city.latitude, longitude: city.longitude } : null;
  };
  const toBring: ShippingItem[] = [
    ...cartItems.map((item) => item.product),
    ...packageCart.flatMap((entry) => entry.items.flatMap((content) => products.filter((product) => product.id === content.productId))),
  ].map((product) => ({ parcel: product.parcel ?? "small", from: cityPoint(product.sellerCityId) }));
  const shipping = serviceOnly ? { fee: 0, km: null } : shippingRates ? quoteShipping(shippingRates, deliveryPin, toBring) : null;
  // With a service, only what its owner offers can be in the same order.
  const misfits = booking ? [
    ...cartItems.filter((item) => !booking.service.productIds.includes(item.product.id)).map((item) => t(item.product.name)),
    ...packageCart.map((entry) => t(entry.name)),
  ] : [];
  const pinNeeded = (shippingRates !== null && shippingNeedsPin(shippingRates)) || elsewhere;
  // Mesob's old charge on the bag: no longer charged (Mesob earns its percent on owners' prices).
  const serviceCharge: number | null = chargeBands ? 0 : null;
  // Whose each thing is (a shop's or service's public page), for a promo code on their items only.
  const bagLines: BagLine[] = [
    ...cartItems.map((item) => ({ ownerKind: item.product.sellerId ? "shop" as const : null, owner: item.product.sellerId ?? null, amount: lineTotal(priceFor(item.product, item.line.options), item.line.quantity) })),
    ...packageCart.map((entry) => ({ ownerKind: entry.kind === "package" && entry.sellerId ? "shop" as const : null, owner: entry.kind === "package" ? entry.sellerId ?? null : null, amount: lineTotal(entry.price, entry.quantity) })),
    ...(booking ? [{ ownerKind: "service" as const, owner: booking.service.sellerId ?? null, amount: booking.service.price }] : []),
  ];
  const promoOff = promo ? promoDiscount({ percent: promo.percent, kind: promo.kind, owner: promo.ownerPageId ?? null }, bagLines) : 0;
  const rideOffer = booking && rideClass ? rideOffers.find((offer) => offer.class === rideClass) : undefined;
  const rideFee = rideOffer ? rideFare(rideOffer.fare, rideHome) : 0;
  // A gift with a message: its QR code comes set in epoxy for the recipient, charged by the order's price.
  const keepsakeCharge = checkoutGift && chargeBands ? keepsakeFee(cartTotal, chargeBands.keepsake) : 0;
  // Spend enough in one order and Mesob takes a percent off (after any promo code).
  const spendBase = Math.max(0, Math.round((cartTotal - promoOff) * 100) / 100);
  const spendSettings = chargeBands?.spend ?? null;
  const spendStep = spendStepFor(spendBase, spendSettings);
  const spendOff = spendDiscountFor(spendBase, spendSettings);
  const spendNext = nextSpendStep(spendBase, spendSettings);
  const beforePaymentFee = Math.round((cartTotal - promoOff - spendOff + (serviceCharge ?? 0) + (shipping?.fee ?? 0) + rideFee + keepsakeCharge) * 100) / 100;
  // In Ethiopia Payo is the default; choosing Chapa adds its fee. Abroad only Chapa, with no fee added.
  const payMethod: PaymentMethod | null = payWith && pricing.paymentMethods.includes(payWith) ? payWith : pricing.paymentMethods[0] ?? null;
  const payFee = paymentFee(beforePaymentFee, payMethod, isLocalBuyer(pricing), pricing.chapaFeePercent);
  const payName = payMethod ? paymentMethodNames[payMethod] : "";
  const orderTotal = Math.round((beforePaymentFee + payFee) * 100) / 100;
  const bagEmpty = cartItems.length === 0 && packageCart.length === 0;

  function loadShippingRates() {
    void fetch("/api/delivery-cities", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: unknown) => { if (Array.isArray(value)) setCities(value as DeliveryCity[]); })
      .catch(() => undefined);
    void fetch("/api/shipping", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((rates: unknown) => { if (isShippingRates(rates)) setShippingRates(rates); })
      .catch(() => undefined);
    void fetch("/api/service-charge", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((bands: unknown) => {
        const both = bands as { products?: ShopFees; services?: ShopFees; keepsake?: unknown; spend?: unknown } | null;
        if (typeof both?.products?.lowFee === "number" && typeof both.services?.lowFee === "number") {
          const keepsake = checkKeepsakeTiers(both.keepsake);
          const spend = checkSpendDiscount(both.spend);
          setChargeBands({ products: both.products, services: both.services, keepsake: "error" in keepsake ? [] : keepsake, spend: "error" in spend ? null : spend });
        }
      })
      .catch(() => undefined);
  }
  function changeBooking(next: ServiceBookingDraft | null) {
    setBooking(next);
    try {
      if (next) window.localStorage.setItem(bookingStorageKey, JSON.stringify(next));
      else window.localStorage.removeItem(bookingStorageKey);
    } catch {
      setNotice(t("Your cart couldn't be saved in this browser."));
    }
  }

  // The service may have a new price, or be gone, since it was chosen.
  async function refreshBooking() {
    const saved = readBookingDraft();
    if (!saved) return;
    try {
      const response = await fetch(`/api/services/${saved.service.id}`, { cache: "no-store" });
      if (response.status === 404) {
        changeBooking(null);
        setNotice(t("The service in your bag is no longer available."));
        return;
      }
      if (!response.ok) return;
      const service = await response.json() as Service;
      if (checkBookingTime(service, saved.date, saved.time)) {
        changeBooking(null);
        setNotice(t("The time you chose for {name} is no longer possible. Book it again.", { name: service.name }));
        return;
      }
      changeBooking({ ...saved, service: {
        id: service.id, name: service.name, price: service.price, regularPrice: service.regularPrice, businessName: service.businessName,
        addressLine1: service.addressLine1, city: service.city, region: service.region, latitude: service.latitude, longitude: service.longitude,
        productIds: service.productIds, ...(service.sellerId ? { sellerId: service.sellerId } : {}),
      } });
    } catch {
      // The order checks the service again.
    }
  }

  // A holiday sale may have started or ended since the page was opened or a package added.
  async function refreshPrices() {
    try {
      const [catalog, packages, currentSale] = await Promise.all(["/api/products", "/api/packages", "/api/holiday-sale"].map(async (address) => {
        const response = await fetch(address, { cache: "no-store" });
        if (!response.ok) throw new Error("unavailable");
        return await response.json() as unknown;
      }));
      setSale(isPublicSale(currentSale) ? currentSale : null);
      if (!Array.isArray(catalog) || !Array.isArray(packages)) return;
      setProducts(catalog as Product[]);
      const saved = readPackageCart();
      if (saved.length) persistPackageCart(repricePackageCart(saved, catalog as Product[], packages as ShopPackage[]));
    } catch {
      // The order checks the prices again.
    }
  }
  // Fresh prices each time the bag or the checkout opens.
  useEffect(() => {
    if (!cartOpen && !checkoutOpen) return;
    loadShippingRates();
    void refreshPrices();
    void refreshBooking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartOpen, checkoutOpen]);

  function persistPackageCart(next: PackageCartEntry[]) {
    setPackageCart(next);
    try {
      savePackageCart(next);
    } catch {
      setNotice(t("Your cart couldn't be saved in this browser."));
    }
  }

  function addPackage(entry: PackageCartEntry) {
    persistPackageCart(addToPackageCart(packageCart, entry));
    setNotice(t("{name} added to your bag", { name: t(entry.name) }));
  }

  function changePackage(key: string, change: number) {
    persistPackageCart(packageCart.flatMap((entry) => {
      if (entry.key !== key) return [entry];
      const quantity = entry.quantity + change;
      return quantity <= 0 ? [] : [{ ...entry, quantity: Math.min(20, quantity) }];
    }));
  }

  function persistCart(next: CartState): boolean {
    latestCart.current = next;
    setCart(next);
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(next));
      return true;
    } catch {
      setNotice(t("Your cart couldn't be saved in this browser."));
      return false;
    }
  }

  /** True when it is in the bag; otherwise a message says why not. */
  async function addToCart(product: Product, options = defaultProductOptions(product)): Promise<boolean> {
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(product.id)}`);
      const latestProduct = response.ok ? (await response.json() as Product) : null;
      if (!latestProduct) throw new Error("This product is no longer available.");
      const next = addProductToCart(latestCart.current, latestProduct, options);
      if (!persistCart(next)) return false;
      setNotice(t("{name} added to your bag", { name: t(product.name) }));
      return true;
    } catch (error) {
      setNotice(error instanceof ProductStockLimitError ? error.translated(t) : t("The product couldn't be added to your bag."));
      return false;
    }
  }

  function updateQuantity(cartKey: string, change: number) {
    const line = cart[cartKey];
    if (!line) return;
    const product = products.find((item) => item.id === line.productId);
    // Pieces go up and down by 1; kg products by their step (e.g. 0.5 kg).
    const quantity = roundQuantity(line.quantity + change * quantityStep(product));
    if (change > 0 && product) {
      // The whole product's stock, and the size's own when it counts one.
      const maxLineQuantity = roomInBag(cart, product, line.options, cartKey);
      if (quantity > maxLineQuantity + 1e-9) {
        setNotice(t("Only {count} {name} can be in your bag.", { count: formatQuantity(Math.max(0, maxLineQuantity), product.saleUnit), name: t(product.name) }));
        return;
      }
    }
    const next = { ...cart };
    if (quantity <= 1e-9) delete next[cartKey];
    else next[cartKey] = { ...line, quantity };
    persistCart(next);
  }

  function beginCheckout() {
    if (!customer) {
      window.location.href = "/account?return=checkout";
      return;
    }
    if (bagEmpty && !booking) {
      setNotice(t("Add a gift to your bag before checking out."));
      return;
    }
    if (misfits.length) return;
    // Booking for themselves: their own name and phone, unless they typed others.
    if (booking?.forSelf) {
      setDelivery((current) => ({
        ...current,
        recipientName: current.recipientName.trim() || customer.name,
        phone: current.phone.trim() || customer.phone || "",
      }));
    }
    setCheckoutError("");
    setCartOpen(false);
    setCheckoutOpen(true);
  }

  function chooseOrderFor(self: boolean) {
    setOrderForSelf(self);
    if (!customer) return;
    if (self) {
      // Their own name and phone, unless they already typed someone's.
      setCheckoutGift(null);
      setDelivery((current) => ({
        ...current,
        recipientName: current.recipientName.trim() || customer.name,
        phone: current.phone.trim() || customer.phone || "",
      }));
    } else {
      // Back to a gift: clear their own details if those were filled in for them.
      setDelivery((current) => current.recipientName.trim() === customer.name && current.phone.trim() === (customer.phone || "")
        ? { ...current, recipientName: "", phone: "" }
        : current);
    }
  }

  function beginGiftCheckout() {
    setOrderForSelf(false);
    if (bagEmpty) {
      setNotice(t("Add a gift to your bag before attaching a video or voice note."));
      document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    beginCheckout();
  }

  function applyFeelingNote(words: string) {
    setNote(words);
    if (bagEmpty) {
      setNotice(t("Your Amharic note is ready. Choose a gift for it, then add your message at checkout."));
      document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    beginCheckout();
    if (customer) {
      // Go straight to the message step, with the note already filled in.
      setRecipient(delivery.recipientName.trim());
      setComposerOpen(true);
      offerSongsFor(words);
    }
  }

  function applySong(song: MusicCard) {
    chooseSong(song);
    if (bagEmpty) {
      setNotice(t("Your song is ready. Choose a gift for it, then add your message at checkout."));
      document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    beginCheckout();
    if (customer) {
      setRecipient(delivery.recipientName.trim());
      setComposerOpen(true);
    }
  }

  function openGiftComposer() {
    if (!checkoutOpen || bagEmpty) {
      setNotice(t("Add a gift to your bag before attaching a video or voice note."));
      return;
    }
    setCheckoutError("");
    setRecipient(delivery.recipientName.trim());
    setComposerOpen(true);
    // Songs are offered once the note is written (straight away if it already is).
    offerSongsFor(note);
  }

  function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCheckoutError("");
    if (!customer) {
      setCheckoutError(t("Sign in to your account before placing an order."));
      return;
    }
    if (!Object.keys(cart).length && !packageCart.length && !booking) {
      setCheckoutError(t("Your bag is empty. Add a gift before checking out."));
      return;
    }
    if (!deliveryForm.check(event)) {
      setCheckoutError(t("Please fix the highlighted details."));
      return;
    }
    if (placeProblem) {
      setCheckoutError(t(placeProblem.error));
      document.getElementById(placeProblem.field === "pin" ? "delivery-pin" : "delivery-city")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!shipping) {
      if (pinNeeded) {
        setCheckoutError(t("Pin the delivery spot on the map so we can work out the shipping fee."));
        document.getElementById("delivery-pin")?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        setCheckoutError(t("The shipping fee couldn't be loaded. Please try again."));
        loadShippingRates();
      }
      return;
    }
    // Never place an order with a charge the customer hasn't seen.
    if (serviceCharge === null) {
      setCheckoutError(t("Mesob's service charge couldn't be loaded. Please try again."));
      loadShippingRates();
      return;
    }
    if (checkoutGift && Date.parse(checkoutGift.unlockAt) < Date.now() - 60_000) {
      setCheckoutError(t("Your message's unlock time has passed. Remove it and attach it again with a new time."));
      return;
    }
    // Payo opens in a new tab beside the page that waits for its approval. The tab is opened now,
    // while the click still counts, or browsers block it.
    let payoTab: Window | null = null;
    if (payMethod === "payo") {
      payoTab = window.open("", "_blank");
      payoTab?.document.write(`<title>Payo</title><p style="font:16px sans-serif;padding:24px">${t("Opening Payo…")}</p>`);
    }
    void submitOrder(payoTab);
  }

  async function submitOrder(payoTab: Window | null = null) {
    setCheckoutError("");
    setPlacingOrder(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: Object.values(cart).map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            options: line.options,
          })),
          packages: packageCart.map(packageOrderRequest),
          delivery: Object.fromEntries(
            Object.entries(orderDelivery).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]),
          ),
          ...(checkoutGift ? { gift: { ...checkoutGift, notifyRecipient }, keepsakeFee: keepsakeCharge } : {}),
          ...(!booking ? { forSelf: orderForSelf, notifyRecipient: !orderForSelf && notifyRecipient } : {}),
          ...(booking ? { service: { id: booking.service.id, date: booking.date, time: booking.time, forSelf: booking.forSelf, textRecipient } } : {}),
          ...(rideOffer ? { ride: { class: rideOffer.class, roundTrip: rideHome, fare: rideFee } } : {}),
          shippingFee: shipping?.fee ?? 0,
          subtotal: cartTotal,
          ...(serviceCharge !== null ? { serviceCharge } : {}),
          ...(payMethod ? { paymentMethod: payMethod, paymentFee: payFee } : {}),
          ...(promo && promoOff > 0 ? { promoCode: promo.code, promoDiscount: promoOff } : {}),
          ...(chargeBands ? { spendDiscount: spendOff } : {}),
          ...(dealer ? { dealerCode: dealer.code } : {}),
        }),
      });
      if (!response.ok) {
        payoTab?.close();
        // The prices may have changed while the checkout was open.
        loadShippingRates();
        void refreshPrices();
        void refreshBooking();
        throw new Error(t(await readApiError(response, "Your order couldn't be placed.")));
      }
      const order = await response.json() as { id: string; orderNumber: string; giftId?: string; recipientNotified?: boolean; paymentRequired?: boolean; paymentMethod?: PaymentMethod; checkoutUrl?: string };
      let cartCleared = true;
      try {
        window.localStorage.removeItem(cartStorageKey);
        window.localStorage.removeItem(packageCartStorageKey);
        window.localStorage.removeItem(bookingStorageKey);
      } catch {
        cartCleared = false;
      }
      setCart({});
      setPackageCart([]);
      setBooking(null);
      setTextRecipient(true);
      if (order.paymentRequired && order.checkoutUrl && order.paymentMethod === "payo") {
        // Payo in the new tab; this page waits for its approval (and has a button if the tab was blocked).
        if (payoTab) {
          payoTab.opener = null;
          payoTab.location.href = order.checkoutUrl;
        }
        window.location.assign(`/checkout/complete?order=${encodeURIComponent(order.id)}`);
        return;
      }
      payoTab?.close();
      if (order.paymentRequired && order.checkoutUrl) {
        // Off to Chapa's checkout page; it returns to /checkout/complete.
        window.location.assign(order.checkoutUrl);
        return;
      }
      void fetch("/api/products")
        .then((catalogResponse) => catalogResponse.json())
        .then((catalog: unknown) => {
          if (Array.isArray(catalog)) setProducts(catalog as Product[]);
        })
        .catch(() => setNotice(t("Order placed; reload to see the updated stock.")));
      setCheckoutOpen(false);
      setCheckoutGift(null);
      setDelivery(emptyDelivery);
      deliveryForm.reset();
      resetComposerFields();
      setRecipient("");
      setNotice([
        order.giftId
          ? order.recipientNotified
            ? t("Order {number} placed with your message. We texted the recipient that a gift is on the way.", { number: order.orderNumber })
            : t("Order {number} placed with your message.", { number: order.orderNumber })
          : t("Order {number} placed.", { number: order.orderNumber }),
        t("Track it in My orders."),
        cartCleared ? "" : t("Your bag could not be cleared; do not place this order again."),
      ].filter(Boolean).join(" "));
    } catch (submitError) {
      setCheckoutError(
        submitError instanceof Error
          ? submitError.message
          : t("Your order and inventory update could not be saved."),
      );
    } finally {
      setPlacingOrder(false);
    }
  }

  function resetComposerFields() {
    setGift(null);
    setSelectedSong(null);
    setMediaFile(null);
    setMediaData("");
    setNote("");
    setNotifyRecipient(true);
    setUnlockAt(unlockPreset("soon"));
    setFormError("");
    giftForm.reset();
  }

  function attachGiftToOrder() {
    if (!gift || !checkoutOpen || bagEmpty) {
      setFormError(t("Add a gift to your order before attaching this message."));
      return;
    }
    setCheckoutGift(gift);
    setComposerOpen(false);
    resetComposerFields();
    setCheckoutError("");
  }

  function acceptMediaFile(file: File | null) {
    setFormError("");
    setGift(null);
    setMediaFile(null);
    setMediaData("");
    if (!file) return;
    const mediaErrors = validateGiftMessage({ note: "", unlockAt: new Date(Date.now() + 3_600_000).toISOString(), media: { type: file.type, size: file.size } });
    if (mediaErrors.media) {
      setFormError(mediaErrors.media);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setMediaFile(file);
        setMediaData(reader.result);
      } else {
        setFormError(t("We couldn't read that file. Please choose another one."));
      }
    };
    reader.onerror = () => setFormError(t("We couldn't read that file. Please try again."));
    reader.readAsDataURL(file);
  }

  function handleMediaChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    acceptMediaFile(file);
  }

  function createGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    if (!checkoutOpen || bagEmpty) {
      setFormError(t("Add a gift to your order before uploading a message."));
      return;
    }
    if (!giftForm.check(event)) return;
    if ((mediaFile && !mediaData) || (!mediaFile && !selectedSong)) {
      setFormError(t("Your file is still loading. Try again in a moment."));
      return;
    }
    const record: GiftRecord = {
      id: crypto.randomUUID(),
      recipient: recipient.trim() || delivery.recipientName.trim(),
      note: note.trim(),
      unlockAt: new Date(unlockAt).toISOString(),
      mediaName: mediaFile ? mediaFile.name : "",
      mediaType: mediaFile ? (mediaFile.type.startsWith("video/") ? "video" : "audio") : null,
      mediaData: mediaFile ? mediaData : "",
      ...(selectedSong ? { songId: selectedSong.id, songTitle: selectedSong.title } : {}),
      notifyRecipient,
    };
    setGift(record);
  }

  function closeComposer() {
    setComposerOpen(false);
    setSongChooser(null);
    setSongSuggestNote(null);
    offeredSongsFor.current = "";
    resetComposerFields();
  }

  function closeCheckout() {
    setCheckoutOpen(false);
    setCheckoutGift(null);
    setComposerOpen(false);
    resetComposerFields();
    setCheckoutError("");
  }

  // Fill in only the address boxes the customer left empty (or still at their defaults).
  // The customer chose what they meant in the map's search: their words become the address.
  function fillAddressFromWords(place: PlaceGuess) {
    setDelivery((current) => ({
      ...current,
      addressLine1: place.addressLine.slice(0, limits.addressLine1.max),
      region: (place.subCity || current.region).slice(0, limits.region.max),
      city: (cities && findCity(cities, place.city)?.name) || current.city,
    }));
  }

  function fillAddressFromMap(found: FoundAddress) {
    setDelivery((current) => ({
      ...current,
      addressLine1: current.addressLine1.trim() || found.addressLine1.slice(0, limits.addressLine1.max),
      region: current.region.trim() || found.region.slice(0, limits.region.max),
    }));
  }

  const deliveryField = (name: DeliveryTextField) => ({
    value: delivery[name],
    onChange: (event: ChangeEvent<HTMLInputElement>) => setDelivery({ ...delivery, [name]: event.target.value }),
    ...deliveryForm.field(name, "delivery"),
  });

  const saleProps = sale ? saleLook(sale) : null;
  return (
    <LookWords t={t}>
    <main {...(saleProps ?? {})} className={`home-page${saleProps?.className ? ` ${saleProps.className}` : ""}`}>
      {look && <style>{lookCss(look)}</style>}
      {previewing && <p className="look-preview-banner" role="status">{t("Preview: not saved yet")}</p>}
      <div className="ethiopian-color-band home-ethiopian-band" aria-hidden="true" />
      {sale && !showSaleSlides ? (
        <a className="announcement sale-announcement" href="#shop" onClick={() => { clearFilters(); setOnlySale(sale.running); }}>
          <span>🎉 <b>{describeSale(sale, lang, t).title}</b> {describeSale(sale, lang, t).dates}</span>
        </a>
      ) : (
        <div className="announcement">
          <span>{t("A little extra love, with every order")}</span>
          <span className="announcement-divider">✳</span>
          <span>{t("Thoughtful gifts, delivered with care")}</span>
        </div>
      )}

      <SiteHeader active="shop" bagCount={cartCount} onOpenBag={() => setCartOpen(true)} onAddMessage={beginGiftCheckout} />

      {sale && showSaleSlides && (catalogLoading && sale.categories.length > 0
        ? <div className="sale-slides sale-slides-loading tilet-cloth" aria-hidden="true" />
        : <SaleSlides sale={sale} products={saleProducts.filter((product) => !product.sellerId)} price={price} onShow={(category) => { clearFilters(); chooseCategory(category ?? "Everything"); setOnlySale(true); }} />)}
      <HomeSales />

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("Made for the moments that matter")}</p>
          <h1>{t("A little something")}<br />{t("that says")} <em>{t("a lot.")}</em></h1>
          <p className="hero-description">
            {t("Lovely things for your favorite people — made more meaningful with a message from you.")}
          </p>
          <div className="hero-actions">
            <a className="button button-dark" href="#shop">{t("Find their something")} <span>↗</span></a>
            <button type="button" className="button button-outline" onClick={() => setFinderOpen(true)}>✨ {t("Help me choose")}</button>
            <button type="button" className="text-button" onClick={beginGiftCheckout}>
              {t("Add a message with a gift")} <span>→</span>
            </button>
          </div>
          <div className="hero-footnote">
            <span className="avatar-stack" aria-hidden="true"><i>J</i><i>A</i><i>M</i></span>
            <span>{t("Little joys, sent with love")} <b>♥</b></span>
          </div>
        </div>
        <div className="hero-visual">
          <HeroBestSellers price={price} fallback={{ src: lookImage("hero"), alt: lookImageAlt("hero", t("A carefully wrapped gift with flowers")) }} />
          <div className="hero-note">
            <span className="note-star">✳</span>
            <span>{t("A gift is nice.")}<br /><em>{t("A message is forever.")}</em></span>
          </div>
          <div className="hero-image-label">{t("THE ART OF GIVING, A LITTLE MORE PERSONALLY")}</div>
        </div>
        <div className="hero-side-label">{t("GOOD THINGS, THOUGHTFULLY GATHERED — EST. 2024")}</div>
      </section>

      <section className="promise-strip" aria-label={t("Our promises")}>
        <div><span className="promise-icon">✿</span><span>{t("Thoughtfully picked")}<br /><b>{t("never just another thing")}</b></span></div>
        <div><span className="promise-icon">♡</span><span>{t("Made more personal")}<br /><b>{t("add your own message")}</b></span></div>
        <div><span className="promise-icon">⌁</span><span>{t("Ready to make them smile")}<br /><b>{t("beautifully gift-wrapped")}</b></span></div>
      </section>

      <section className="shop-section" id="shop">
        <InviteWelcome translate={t} />
        <UpcomingDate signedIn={Boolean(session?.user?.id)} translate={t} />
        <div className="section-heading">
          <div>
            <p className="eyebrow">{t("A good place to start")}</p>
            <h2>{t("Small things.")}<br /><em>{t("Big feelings.")}</em></h2>
          </div>
          <p className="section-aside">{t("For birthdays, just-because days,")}{" "}<br />{t("and all the days in between.")}</p>
        </div>
        <button type="button" className="gift-finder-banner" onClick={() => setFinderOpen(true)}>
          <span aria-hidden="true">🎁</span>
          <span><b>{t("Not sure what to give?")}</b> {t("Tell us who it is for, and we will help you choose a gift or a package.")}</span>
          <span className="gift-finder-banner-go">{t("Help me choose")} →</span>
        </button>
        <div className="shop-filters" role="search">
          <label className="shop-search">
            <span className="visually-hidden">{t("Search gifts")}</span>
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => { setSearchQuery(event.target.value); setShownCount(PRODUCTS_PER_PAGE); }}
              placeholder={t("Search gifts: roses, coffee, ጽጌረዳ…")}
              maxLength={60}
              enterKeyHint="search"
            />
            {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label={t("Clear search")}>×</button>}
          </label>
          <label className="shop-select">
            <span>{t("Price")}</span>
            <select value={priceBand} onChange={(event) => { setPriceBand(event.target.value as PriceBandKey); setShownCount(PRODUCTS_PER_PAGE); }}>
              {PRICE_BANDS.map((band) => (
                <option value={band.key} key={band.key}>
                  {band.key === "any" ? t("Any price") : band.max === Infinity ? t("Over {price}", { price: price(band.min) }) : band.min === 0 ? t("Under {price}", { price: price(band.max) }) : `${price(band.min)} – ${price(band.max)}`}
                </option>
              ))}
            </select>
          </label>
          <label className="shop-select">
            <span>{t("Sort")}</span>
            <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)}>
              <option value="newest">{t("Newest")}</option>
              <option value="price-asc">{t("Price: low to high")}</option>
              <option value="price-desc">{t("Price: high to low")}</option>
            </select>
          </label>
          {anyOnSale && (
            <button type="button" className="sale-filter" aria-pressed={saleOnly} onClick={() => showOnlySale(!saleOnly)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10.6 2.5H17v6.4l-8 8.1L2.5 10.6z" /><circle cx="13.6" cy="5.9" r="1.1" /></svg>
              {t("On sale")} <small>{saleProducts.length}</small>
              {saleOnly && <span aria-hidden="true">×</span>}
            </button>
          )}
        </div>
        <div className="category-row" aria-label={t("Filter products by category")}>
          {categories.map((category) => (
            <button
              type="button"
              key={category}
              className={`category-chip${activeCategory === category ? " active" : ""}`}
              onClick={() => chooseCategory(category)}
              aria-pressed={activeCategory === category}
            >
              {t(category)}
            </button>
          ))}
          <span className="product-count">{catalogLoading ? t("Loading…") : visibleProducts.length === 1 ? t("1 lovely thing") : t("{count} lovely things", { count: visibleProducts.length })}</span>
        </div>
        <NearMeBar note={(() => {
          const count = visibleProducts.filter((product) => nearRank(product) === 0).length;
          return count ? t("{count} from shops near you come first", { count }) : t("No shops near you yet; everything still delivers to you");
        })()} />
        {catalogLoading ? (
          <div className="product-grid" aria-busy="true" aria-label={t("Loading gifts")}>
            {Array.from({ length: 6 }, (_, index) => (
              <div className="product-card skeleton-card" key={index}>
                <div className="product-image skeleton" />
                <div className="skeleton skeleton-line" />
                <div className="skeleton skeleton-line short" />
              </div>
            ))}
          </div>
        ) : visibleProducts.length === 0 && filtering ? (
          <div className="orders-empty catalog-empty">
            <span>⌕</span>
            <h3>{searchWords.length ? t("No gifts match “{query}”.", { query: searchQuery.trim() }) : t("No gifts match these filters.")}</h3>
            <p>{t("Try another word, a different price or another category.")}</p>
            <button type="button" className="button button-dark" onClick={clearFilters}>{t("Show all gifts")} <span>↺</span></button>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="orders-empty catalog-empty"><span>♡</span><h3>{t("New gifts are on their way.")}</h3><p>{t("Our shelves are being restocked. Check back soon.")}</p></div>
        ) : (
        <div className="product-grid">
          {shownProducts.map((product, index) => (
            <ProductCard key={product.id} product={product} index={index} near={nearRank(product) === 0} onAdd={(item, options) => void addToCart(item, options)} />
          ))}
        </div>
        )}
        {visibleProducts.length > shownCount && (
          <div className="show-more-row">
            <button className="button button-light show-more-button" type="button" onClick={() => setShownCount((count) => count + PRODUCTS_PER_PAGE)}>
              {t("Show more gifts")} <span>({t("{count} more", { count: visibleProducts.length - shownCount })})</span>
            </button>
          </div>
        )}
        <div className="shop-footer">
          <span>{t("Something for every kind of someone.")}</span>
          <button className="text-button" type="button" onClick={() => { clearFilters(); document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" }); }}>
            {t("See all the lovely things")} <span>→</span>
          </button>
        </div>
      </section>

      <PackagesSection products={products} onAdd={addPackage} />

      <ServicesSection />

      <SellersSection />

      {wordCards.length > 0 && <section className="feelings-section" id="feelings" aria-labelledby="feelings-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{t("Say it the Ethiopian way")}</p>
            <h2 id="feelings-title">{t("Words that carry")}<br /><em>{t("the whole heart.")}</em></h2>
          </div>
          <p className="section-aside">{t("Pick a feeling and we'll put the Amharic words")}{" "}<br />{t("on your gift note. You can change them anytime.")}</p>
        </div>
        <div className="feelings-grid">
          {wordCards.map((card) => {
            const occasion = lang === "am" ? card.occasionAm || card.occasionEn : card.occasionEn || card.occasionAm;
            return (
              <button
                key={card.id}
                type="button"
                className={`feeling-card feeling-${card.colour}`}
                onClick={() => applyFeelingNote(card.note)}
              >
                {card.symbol && <span className="feeling-symbol" aria-hidden="true">{card.symbol}</span>}
                <span className="feeling-word" lang="am">{card.word}</span>
                {lang !== "am" && (card.sound || card.meaningEn) && (
                  <span className="feeling-meaning"><i>{card.sound}</i>{card.sound && card.meaningEn ? " · " : ""}{card.meaningEn}</span>
                )}
                {occasion && <span className="feeling-occasion">{occasion}</span>}
                <span className="feeling-note" lang="am">“{card.note}”</span>
                {lang !== "am" && card.gloss && <span className="feeling-gloss">{card.gloss}</span>}
                <span className="feeling-cta">{t("Use these words")} <span aria-hidden="true">→</span></span>
              </button>
            );
          })}
        </div>
      </section>}

      {musicCards.length > 0 && <section className="music-section" id="songs" aria-labelledby="songs-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{t("Send a song with your gift")}</p>
            <h2 id="songs-title">{t("When words aren't enough,")}<br /><em>{t("let a song say it.")}</em></h2>
          </div>
          <p className="section-aside">{t("Play a song, read its lyrics, and send it with your gift.")}{" "}<br />{t("They hear it when they open your message.")}</p>
        </div>
        {songCategories.length > 0 && (
          <div className="music-categories" role="group" aria-label={t("Song categories")}>
            <button type="button" className={`category-chip${songCategory === "all" ? " active" : ""}`} aria-pressed={songCategory === "all"} onClick={() => setSongCategory("all")}>{t("All songs")}</button>
            {songCategories.map((category) => (
              <button
                type="button"
                key={category.id}
                className={`category-chip${songCategory === category.id ? " active" : ""}`}
                aria-pressed={songCategory === category.id}
                onClick={() => setSongCategory(category.id)}
              >
                {categoryName(category, lang)} <small>{musicCards.filter((song) => song.category?.id === category.id).length}</small>
              </button>
            ))}
            {musicCards.some((song) => !song.category) && (
              <button type="button" className={`category-chip${songCategory === "other" ? " active" : ""}`} aria-pressed={songCategory === "other"} onClick={() => setSongCategory("other")}>{t("Other songs")}</button>
            )}
          </div>
        )}
        <div className="music-grid">
          {shownSongs.map((song) => {
            const chosen = selectedSong?.id === song.id;
            return (
              <article className={`music-card${chosen ? " chosen" : ""}`} key={song.id}>
                {song.artistPhoto && <SongPhoto song={song} className="music-card-photo" />}
                {song.category && <span className="music-card-category">{categoryName(song.category, lang)}</span>}
                <h3>{song.title}</h3>
                {song.artist && <p className="music-card-artist">{song.artist}</p>}
                <SongPlayer src={musicAudioUrl(song)} title={song.title} playLabel={t("Play")} pauseLabel={t("Pause")} />
                {song.note && <p className="feeling-note" lang="am">“{song.note}”</p>}
                {song.lyrics && (
                  <details className="song-lyrics">
                    <summary>{t("Lyrics")}</summary>
                    <p lang="am">{plainLyrics(song.lyrics)}</p>
                  </details>
                )}
                <button type="button" className="music-card-send" onClick={() => applySong(song)} aria-pressed={chosen}>
                  {chosen ? t("Chosen for your gift ✓") : <>{t("Send this song")} <span aria-hidden="true">→</span></>}
                </button>
              </article>
            );
          })}
        </div>
      </section>}

      <section className="keepsake-section" id="story">
        <div className="keepsake-art">
          {/* The picture chosen in Admin → Home page; built in: Unsplash photo-1523693916903-027d144a2b7d, Unsplash License. */}
          <img
            src={lookImage("story")}
            alt={lookImageAlt("story", t("A bouquet of pink roses with a QR card"))}
            loading="lazy"
          />
          {siteOrigin && (
            <div className="keepsake-qr" aria-hidden="true">
              <QRCodeSVG value={`${siteOrigin}/scan`} size={74} level="H" marginSize={1} bgColor="#ffffff" fgColor="#111111" imageSettings={qrLogo(74)} />
              <span>📱 {t("Scan to hear me")}</span>
            </div>
          )}
          <div className="keepsake-stamp">{t("A LITTLE")}<br />{t("NOTE FROM")}<br />{t("YOU")} <span>♡</span></div>
        </div>
        <div className="keepsake-copy">
          <p className="eyebrow">{t("Your voice. Their favorite gift.")}</p>
          <h2>{t("Some things are")}<br />{t("better")} <em>{t("heard.")}</em></h2>
          <p>
            {t("Tuck a video or voice note into your gift. When a delivery person picks it up, we text them that it's on its way so they can confirm the location. A QR card goes with the parcel: when it arrives they scan it, we text them a code, and your gift rises out of the mesob with your message. You'll be told when it arrives, when they open it, and when they say thank you.")}
          </p>
          <div className="steps">
            <div><span>01</span><b>{t("Record a little love")}</b></div>
            <div><span>02</span><b>{t("Pick the perfect moment")}</b></div>
            <div><span>03</span><b>{t("They scan, unlock & smile")}</b></div>
          </div>
          <button className="button button-dark" type="button" onClick={beginGiftCheckout}>
            {t("Add a message with a gift")} <span>↗</span>
          </button>
          <small className="demo-caption">{t("Gift messages are stored securely and unlock only for the recipient.")}</small>
        </div>
      </section>

      <SiteFooter translate={t} />

      {notice && <div className="toast" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label={t("Dismiss")}>×</button></div>}

      {finderOpen && <GiftFinder onAddProduct={addToCart} onAddPackage={addPackage} onOpenBag={() => { setFinderOpen(false); setCartOpen(true); }} onClose={closeFinder} />}
      {cartOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setCartOpen(false);
        }}>
          <aside className="side-panel cart-panel" aria-label={t("Your bag")}>
            <div className="panel-heading">
              <div><p className="eyebrow">{t("A good choice")}</p><h2>{t("Your bag")} <span>({cartCount})</span></h2></div>
              <button type="button" className="close-button" onClick={() => setCartOpen(false)} aria-label={t("Close bag")}>×</button>
            </div>
            {bagEmpty && !booking ? (
              <div className="empty-cart"><span>♡</span><h3>{t("A little room for something lovely.")}</h3><p>{t("Your bag is taking a well-deserved breather.")}</p><button className="button button-dark" onClick={() => { setCartOpen(false); document.querySelector("#shop")?.scrollIntoView({ behavior: "smooth" }); }}>{t("Find a gift")} <span>→</span></button></div>
            ) : (
              <>
                <div className="cart-list">
                  {booking && (
                    <div className="cart-item cart-package cart-service">
                      <span className="cart-package-icon" aria-hidden="true">🎀</span>
                      <div className="cart-item-info">
                        <h3>{booking.service.name}</h3>
                        <small className="cart-option">{booking.service.businessName} · {booking.forSelf ? t("For me") : t("For someone I love")}</small>
                        <small className="cart-option">📅 {bookingTime(ethiopiaTime(booking.date, booking.time), lang, calendar)}</small>
                        <span>{price(booking.service.price)} <RegularPrice item={booking.service} price={price} /></span>
                        <div className="cart-service-actions"><a href={`/services/${booking.service.id}`}>{t("Change")}</a><button type="button" onClick={() => changeBooking(null)}>{t("Remove")}</button></div>
                      </div>
                    </div>
                  )}
                  {misfits.length > 0 && booking && (
                    <p className="cart-service-hint" role="alert">⚠ {t("{names} can't be in the same order as {service}: only the gifts offered with it can. Remove them to book, or remove the service to order them on their own.", { names: misfits.join(", "), service: booking.service.name })}</p>
                  )}
                  {cartItems.map(({ key, line, product }) => (
                    <div className="cart-item" key={key}>
                      <ProductMedia src={productImageForOptions(product, line.options)} alt="" />
                      <div className="cart-item-info"><h3>{t(product.name)}</h3>{Object.entries(line.options).map(([name, value]) => <small className="cart-option" key={name}>{t(name)}: {t(value)}</small>)}<span>{price(priceFor(product, line.options))} <RegularPrice item={product} price={price} />{priceUnitLabel(product) && <> {t(priceUnitLabel(product))}</>}{soldByAmount(product) && <> · <b>{price(lineTotal(priceFor(product, line.options), line.quantity))}</b></>}</span><div className="quantity-control"><button aria-label={soldByAmount(product) ? t("Less {name}", { name: t(product.name) }) : t("Remove one {name}", { name: t(product.name) })} onClick={() => updateQuantity(key, -1)}>−</button><span>{formatQuantity(line.quantity, product.saleUnit)}</span><button aria-label={soldByAmount(product) ? t("More {name}", { name: t(product.name) }) : t("Add one {name}", { name: t(product.name) })} onClick={() => updateQuantity(key, 1)}>+</button></div></div>
                    </div>
                  ))}
                  {packageCart.map((entry) => (
                    <div className="cart-item cart-package" key={entry.key}>
                      {entry.image ? <ProductMedia src={entry.image} alt="" /> : <span className="cart-package-icon" aria-hidden="true">🧺</span>}
                      <div className="cart-item-info">
                        <h3>🧺 {t(entry.name)}</h3>
                        <small className="cart-option">{entry.items.map((item) => `${formatQuantity(item.quantity, item.unit)} ${t(item.name)}`).join(" · ")}</small>
                        {entry.budget ? <small className="cart-option">{t("Fitted to a budget of {amount}", { amount: price(entry.budget) })}</small> : null}
                        <span>{price(entry.price)}</span>
                        <div className="quantity-control"><button aria-label={t("Remove one {name}", { name: t(entry.name) })} onClick={() => changePackage(entry.key, -1)}>−</button><span>{entry.quantity}</span><button aria-label={t("Add one {name}", { name: t(entry.name) })} onClick={() => changePackage(entry.key, 1)}>+</button></div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="cart-summary"><div><span>{t("Subtotal")}</span><b>{price(cartTotal)}</b></div>{spendOff > 0 && spendStep && <div className="cart-spend-discount"><span>{t("Spend discount · {percent}% off", { percent: spendStep.percent })}</span><b>−{price(spendOff)}</b></div>}{spendNext && !bagEmpty && <p className="spend-nudge">{spendOff > 0 ? t("Add {amount} more to get {percent}% off.", { amount: price(spendNext.more), percent: spendNext.step.percent }) : t("Spend {amount} more and get {percent}% off your order.", { amount: price(spendNext.more), percent: spendNext.step.percent })}</p>}{serviceCharge !== null && serviceCharge > 0 && <div className="cart-service-charge"><span>{t("Mesob service charge")}</span><b>{price(serviceCharge)}</b></div>}{!serviceOnly && shippingRates !== null && (() => {
                  const rates = parcelSizes.map((parcel) => rateFor(shippingRates, parcel));
                  if (rates.every((rate) => rate.initialPrice === 0 && rate.pricePerKm === 0)) return null;
                  const sameForAll = rates.every((rate) => rate.initialPrice === rates[0].initialPrice && rate.pricePerKm === rates[0].pricePerKm);
                  return <p className="cart-shipping-note">{!sameForAll
                    ? t("Shipping is added at checkout, by the size of the gifts and the distance.")
                    : rates[0].pricePerKm > 0 ? t("Shipping is added at checkout: {initial} + {perKm} per km.", { initial: price(rates[0].initialPrice), perKm: price(rates[0].pricePerKm) }) : t("Shipping is added at checkout: {initial}.", { initial: price(rates[0].initialPrice) })}</p>;
                })()}<p>{customer ? booking ? serviceOnly ? t("Next: who it's for.") : t("Next: who it's for, and your message.") : t("Add their delivery details before placing your order.") : t("Create an account and verify your phone before checkout.")}</p><button type="button" className="button button-dark checkout-button" disabled={(bagEmpty && !booking) || misfits.length > 0} onClick={beginCheckout}>{customer ? booking ? t("Continue") : t("Add delivery details") : t("Sign in to checkout")} <span>↗</span></button><small>{pricing.onlinePayment ? (pricing.paymentMethods[0] === "payo" ? (pricing.paymentMethods.length > 1 ? t("Pay with Payo (telebirr or your bank) or Chapa") : t("Pay with Payo: telebirr or your bank")) : pricing.currency === "USD" ? t("Pay securely with Chapa in US dollars") : t("Pay securely with Chapa in birr")) : t("Online payment isn\u2019t connected yet")}</small></div>
              </>
            )}
          </aside>
        </div>
      )}

      {checkoutOpen && (
        <div className="modal-backdrop checkout-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeCheckout();
        }}>
          <section className="checkout-modal" aria-labelledby="checkout-title">
            <button type="button" className="close-button modal-close" onClick={closeCheckout} aria-label={t("Close checkout")}>×</button>
            <div className="checkout-intro">
              <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("Sending a little love")}</p>
              {booking ? (
                <>
                  <h2 id="checkout-title">{t("Who is this")}<br /><em>{t("service for?")}</em></h2>
                  <p>{serviceOnly ? t("We text them the place, the time and their service code.") : t("The gift waits for them at the service.")}</p>
                </>
              ) : (
                <>
                  <h2 id="checkout-title">{t("Where should")}<br /><em>{orderForSelf ? t("your order go?") : t("their gift go?")}</em></h2>
                  <p>{orderForSelf ? t("Your own name and phone are filled in. Add where to bring it.") : t("We'll need their delivery details so this little something finds the right doorstep.")}</p>
                </>
              )}
            </div>
            <form className="delivery-form" onSubmit={placeOrder} noValidate>
              {booking && (
                <div className="checkout-service">
                  <span aria-hidden="true">🎀</span>
                  <div>
                    <b>{booking.service.name}</b>
                    <small>📅 {bookingTime(ethiopiaTime(booking.date, booking.time), lang, calendar)}</small>
                    <small>📍 {booking.service.businessName}, {booking.service.addressLine1}, {booking.service.city}</small>
                  </div>
                </div>
              )}
              <div className="delivery-section-heading">
                <span>01</span><b>{booking ? t("Who it's for") : orderForSelf ? t("Your delivery") : t("Recipient & delivery")}</b>
              </div>
              {!booking && (
                <div className="order-for-choice" role="radiogroup" aria-label={t("Who is it for?")}>
                  <button type="button" role="radio" aria-checked={!orderForSelf} className={!orderForSelf ? "chosen" : ""} onClick={() => chooseOrderFor(false)}>
                    <span aria-hidden="true">🎁</span><b>{t("A gift for someone")}</b><small>{t("We send it to them")}</small>
                  </button>
                  <button type="button" role="radio" aria-checked={orderForSelf} className={orderForSelf ? "chosen" : ""} onClick={() => chooseOrderFor(true)}>
                    <span aria-hidden="true">🛍</span><b>{t("For me")}</b><small>{t("You receive it yourself")}</small>
                  </button>
                </div>
              )}
              <div className="delivery-fields">
                <label className="field-label">{t("Recipient's full name")}
                  <input {...deliveryField("recipientName")} autoComplete="shipping name" maxLength={limits.recipientName.max} placeholder={t("e.g. Hanna Tesfaye")} />
                  <FieldError idPrefix="delivery" name="recipientName" message={deliveryForm.errors.recipientName} />
                </label>
                <label className="field-label">{t("Recipient's phone number")}
                  <input {...deliveryField("phone")} type="tel" inputMode="tel" autoComplete="shipping tel" placeholder="0912 345 678" maxLength={25} />
                  {deliveryForm.errors.phone
                    ? <FieldError idPrefix="delivery" name="phone" message={deliveryForm.errors.phone} />
                    : <FieldHint>{booking ? t("We text the service code to this number.") : orderForSelf ? t("We text the delivery code to this number.") : checkoutGift ? t("They'll get the delivery code and gift link on this number.") : t("They'll get the delivery code on this number.")}</FieldHint>}
                </label>
                {!booking && !orderForSelf && (
                  <label className="notify-recipient full-width">
                    <input type="checkbox" checked={notifyRecipient} onChange={(event) => setNotifyRecipient(event.target.checked)} />
                    <span>
                      <b>{t("Text {name} to confirm where to deliver it", { name: (delivery.recipientName.trim().split(" ")[0] || t("them")) })}</b>
                      <small>{t("Right after you pay, we text {phone} a link to confirm or change the delivery location, and send it on Telegram too if they use Mesob there. Untick to keep it a complete surprise.", { phone: delivery.phone.trim() || t("their phone") })}</small>
                    </span>
                  </label>
                )}
                {booking && !booking.forSelf && (
                  <label className="notify-recipient full-width">
                    <input type="checkbox" checked={textRecipient} onChange={(event) => setTextRecipient(event.target.checked)} />
                    <span>
                      <b>{t("Text {name} about the service", { name: delivery.recipientName.trim().split(" ")[0] || t("them") })}</b>
                      <small>{t("They get the place, the time and their service code. Untick to surprise them: you'll find the code in your orders and bring them yourself.")}</small>
                    </span>
                  </label>
                )}
                {booking && rideOffers.length > 0 && (
                  <fieldset className="ride-choice full-width">
                    <legend>{t("A ride to {place}?", { place: booking.service.businessName })}</legend>
                    <small>{booking.forSelf
                      ? t("A Mesob driver picks you up and takes you there. You pin where to be picked up on your booking page.")
                      : t("A Mesob driver picks {name} up and takes them there. They pin where to be picked up on their booking page.", { name: delivery.recipientName.trim().split(" ")[0] || t("them") })}</small>
                    <label className={`ride-class${rideClass === "" ? " chosen" : ""}`}>
                      <input type="radio" name="ride-class" checked={rideClass === ""} onChange={() => setRideClass("")} />
                      <span><b>{t("No ride")}</b></span>
                    </label>
                    {rideOffers.map((offer) => (
                      <label key={offer.class} className={`ride-class${rideClass === offer.class ? " chosen" : ""}`}>
                        <input type="radio" name="ride-class" checked={rideClass === offer.class} onChange={() => setRideClass(offer.class)} />
                        <span><b>{t(rideClassNames[offer.class])}</b><small>{t(rideClassHints[offer.class])}</small></span>
                        <em>{price(offer.fare)}</em>
                      </label>
                    ))}
                    {rideClass && (
                      <label className="notify-recipient">
                        <input type="checkbox" checked={rideHome} onChange={(event) => setRideHome(event.target.checked)} />
                        <span><b>{t("And home again after (+{fare})", { fare: price(rideOffer?.fare ?? 0) })}</b>
                          <small>{t("Pickups within {km} km of the service.", { km: rideOffer?.maxKm ?? 0 })}</small></span>
                      </label>
                    )}
                  </fieldset>
                )}
                {!booking && <>
                <label className="field-label full-width delivery-city-first">{t("City")}
                  <select id="delivery-city" value={cities ? findCity(cities, delivery.city)?.name ?? (elsewhere ? otherTownValue : "") : delivery.city} autoComplete="off"
                    onChange={(event) => {
                      const other = event.target.value === otherTownValue;
                      setOtherTown(other);
                      setDelivery({ ...delivery, city: other ? "" : event.target.value });
                    }} {...deliveryForm.field("city", "delivery")}>
                    {cities ? <>
                      {!findCity(cities, delivery.city) && !elsewhere && <option value="" disabled>{t("Choose the city")}</option>}
                      {cities.map((city) => <option key={city.id} value={city.name}>{lang === "am" && city.nameAm ? city.nameAm : city.name}</option>)}
                      {abroad && <option value={otherTownValue}>{t("Another town in Ethiopia")}</option>}
                    </> : <option value={delivery.city}>{t(delivery.city)}</option>}
                  </select>
                  <FieldError idPrefix="delivery" name="city" message={deliveryForm.errors.city} />
                  {cities && <FieldHint>{t("Choose the city first: the map below goes there.")} {abroad
                    ? t("We deliver anywhere in Ethiopia. Outside {cities} the fee is by the kilometre.", { cities: cities.map((city) => (lang === "am" && city.nameAm ? city.nameAm : city.name)).join(", ") })
                    : t("We deliver only in {cities} for now.", { cities: cities.map((city) => (lang === "am" && city.nameAm ? city.nameAm : city.name)).join(", ") })}</FieldHint>}
                </label>
                {elsewhere && (
                  <label className="field-label full-width">{t("Town or village")}
                    <input value={delivery.city} maxLength={limits.city.max} autoComplete="shipping address-level2" placeholder={t("e.g. Debre Markos")}
                      onChange={(event) => setDelivery({ ...delivery, city: event.target.value })} />
                    <FieldHint>{t("Then pin where they live on the map below: the delivery fee is worked out from it.")}</FieldHint>
                    {placeProblem?.field === "city" && <p className="field-error" role="alert">{t(placeProblem.error)}</p>}
                  </label>
                )}
                <div className="field-label full-width location-field" id="delivery-pin">
                  <span className="location-label">{t("Pin their location on the map")}{!pinNeeded && <> <span>{t("OPTIONAL")}</span></>}</span>
                  <FieldHint>{pinNeeded ? t("We use it to work out the shipping fee and to find the exact door. We'll fill in the address below where we can.") : t("Helps the delivery person find the exact door. We'll fill in the address below where we can.")}</FieldHint>
                  <LocationPicker
                    value={deliveryPin}
                    onChange={(point) => setDelivery((current) => ({
                      ...current, latitude: point?.latitude ?? null, longitude: point?.longitude ?? null,
                      // The pin says which of our cities it is.
                      city: (point && cities && cityAt(cities, point)?.name) || current.city,
                    }))}
                    onAddressFound={fillAddressFromMap}
                    onPlaceChosen={fillAddressFromWords}
                    area={(() => { const chosen = cities ? findCity(cities, delivery.city) : undefined; return chosen ? { latitude: chosen.latitude, longitude: chosen.longitude, radiusKm: chosen.radiusKm } : null; })()}
                  />
                  {placeProblem?.field === "pin" && <p className="field-error" role="alert">{t(placeProblem.error)}</p>}
                </div>
                <label className="field-label full-width">{t("Street address or landmark")}
                  <input {...deliveryField("addressLine1")} autoComplete="shipping address-line1" maxLength={limits.addressLine1.max} placeholder={t("e.g. Bole, near Edna Mall")} />
                  <FieldError idPrefix="delivery" name="addressLine1" message={deliveryForm.errors.addressLine1} />
                </label>
                <label className="field-label full-width">{t("House, apartment, floor")} <span>{t("OPTIONAL")}</span>
                  <input {...deliveryField("addressLine2")} autoComplete="shipping address-line2" maxLength={limits.addressLine2.max} placeholder={t("e.g. House no. 214, 3rd floor")} />
                  <FieldError idPrefix="delivery" name="addressLine2" message={deliveryForm.errors.addressLine2} />
                </label>
                <label className="field-label">{t("Sub-city / region")}
                  <input {...deliveryField("region")} autoComplete="shipping address-level1" maxLength={limits.region.max} placeholder={t("e.g. Bole")} />
                  <FieldError idPrefix="delivery" name="region" message={deliveryForm.errors.region} />
                </label>
                <label className="field-label">{t("Postal code")} <span>{t("OPTIONAL")}</span>
                  <input {...deliveryField("postalCode")} autoComplete="shipping postal-code" maxLength={limits.postalCode.max} />
                  <FieldError idPrefix="delivery" name="postalCode" message={deliveryForm.errors.postalCode} />
                </label>
                </>}
              </div>

              {!serviceOnly && !orderForSelf && <>
              <div className="delivery-section-heading gift-attach-heading">
                <span>02</span><b>{t("Add a private video or voice note")}</b><em>{t("OPTIONAL")}</em>
              </div>
              {checkoutGift ? (
                <div className="attached-gift">
                  <span className="attached-gift-icon">✓</span>
                  <div><b>{[
                    checkoutGift.mediaType ? `${checkoutGift.mediaType === "video" ? t("Video message") : t("Voice message")} · ${checkoutGift.mediaName}` : "",
                    checkoutGift.songTitle ? `♪ ${checkoutGift.songTitle}` : "",
                  ].filter(Boolean).join(" + ")}</b><small>{t("Opens {date}", { date: showMoment(checkoutGift.unlockAt, lang, calendar) })} · {t("we print a QR card for the parcel")}</small></div>
                  <button type="button" onClick={() => setCheckoutGift(null)}>{t("Remove")}</button>
                </div>
              ) : (
                <button type="button" className="attach-gift-button" onClick={openGiftComposer}>
                  <span className="attach-gift-plus">+</span>
                  <span><b>{t("Add a message for them")}</b><small>{booking ? t("Record a video or voice note, or send a song. They scan the QR card on the gift to open it.") : t("Record a video or voice note, or send a song. They scan the QR on the parcel to open it.")}</small></span>
                  <span className="attach-gift-arrow">↗</span>
                </button>
              )}
              </>}

              <div className="checkout-order-total checkout-order-part"><span>{cartCount === 1 ? t("1 item") : t("{count} items", { count: cartCount })}</span><b>{price(cartTotal)}</b></div>
              {(serviceCharge === null || serviceCharge > 0) && (
                <div className="checkout-order-total checkout-order-part">
                  <span>{t("Mesob service charge")}</span>
                  <b>{serviceCharge !== null ? price(serviceCharge) : t("Loading…")}</b>
                </div>
              )}
              {keepsakeCharge > 0 && (
                <div className="checkout-order-total checkout-order-part">
                  <span title={t("Your message's QR code, set in epoxy and given with the gift.")}>{t("QR keepsake in epoxy")}</span>
                  <b>{price(keepsakeCharge)}</b>
                </div>
              )}
              {rideFee > 0 && rideOffer && (
                <div className="checkout-order-total checkout-order-part">
                  <span>{t("{class} ride", { class: t(rideClassNames[rideOffer.class]) })}{rideHome ? ` · ${t("there and back")}` : ""}</span>
                  <b>{price(rideFee)}</b>
                </div>
              )}
              <div className="checkout-order-total checkout-order-part" aria-live="polite">
                <span>{t("Shipping")}{shipping?.km != null ? ` · ${t("{km} km", { km: shipping.km })}` : ""}</span>
                <b>{shipping ? (shipping.fee > 0 ? price(shipping.fee) : t("Free")) : pinNeeded ? t("Pin the spot on the map") : t("Loading…")}</b>
              </div>
              <CheckoutCodes promo={promo} onPromo={setPromo} discount={promoOff} dealer={dealer} onDealer={setDealer} price={price} />
              {spendOff > 0 && spendStep && (
                <div className="checkout-order-total checkout-order-part spend-discount-line">
                  <span>{t("Spend discount · {percent}% off", { percent: spendStep.percent })}</span>
                  <b>−{price(spendOff)}</b>
                </div>
              )}
              {spendNext && <p className="spend-nudge">{t("Add {amount} more to get {percent}% off.", { amount: price(spendNext.more), percent: spendNext.step.percent })}</p>}
              {pricing.paymentMethods.length > 1 && (
                <fieldset className="pay-methods">
                  <legend>{t("How do you want to pay?")}</legend>
                  {pricing.paymentMethods.map((method) => (
                    <label key={method} className={`pay-method${payMethod === method ? " chosen" : ""}`}>
                      <input type="radio" name="pay-method" value={method} checked={payMethod === method} onChange={() => setPayWith(method)} />
                      <span>
                        <b>{paymentMethodNames[method]}{method === "payo" && <em className="pay-method-tag">{t("No extra fee")}</em>}</b>
                        <small>{method === "payo"
                          ? t("telebirr or a bank transfer (CBE, Abyssinia and other banks).")
                          : pricing.chapaFeePercent > 0
                            ? t("Other wallets (CBE Birr, M-Pesa…), banks or a card. Chapa adds a {percent}% transaction fee.", { percent: pricing.chapaFeePercent })
                            : t("Other wallets (CBE Birr, M-Pesa…), banks or a card.")}</small>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              {payFee > 0 && (
                <div className="checkout-order-total checkout-order-part">
                  <span>{t("Chapa transaction fee")} · {pricing.chapaFeePercent}%</span>
                  <b>{price(payFee)}</b>
                </div>
              )}
              <div className="checkout-order-total"><span>{pricing.onlinePayment ? t("Total to pay") : t("Total")}</span><b>{shipping && serviceCharge !== null ? price(orderTotal) : "—"}</b></div>
              {pricing.currency === "USD" && (
                <p className="checkout-currency-note">
                  {t("You're shopping from outside Ethiopia, so you pay in US dollars.")} {rateNote} {t("That is {amount}.", { amount: formatPrice(orderTotal) })}
                </p>
              )}
              {pricing.rateUnavailable && (
                <p className="checkout-currency-note">{t("We couldn't load today's US dollar rate, so this order is priced in birr.")}</p>
              )}
              {checkoutError && <p className="form-error form-error-banner" role="alert">{checkoutError}</p>}
              <SubmitButton busy={placingOrder} busyLabel={pricing.onlinePayment ? t("Opening secure payment…") : t("Placing your order…")} className="button button-dark place-order-button" arrow="↗">{pricing.onlinePayment ? (shipping && serviceCharge !== null ? t("Pay {amount} with {provider}", { amount: price(orderTotal), provider: payName }) : t("Pay with {provider}", { provider: payName })) : t("Place order")}</SubmitButton>
              <p className="privacy-note">{pricing.onlinePayment
                ? payMethod === "payo"
                  ? t("Payo opens in a new tab: send the money to Mesob by telebirr or your bank with the reference it shows. Your order is confirmed once Payo approves the payment.")
                  : pricing.currency === "USD"
                  ? t("You'll finish paying on Chapa's secure page by card. Your order is confirmed once the payment goes through.")
                  : t("You'll finish paying on Chapa's secure page with telebirr, CBE Birr, M-Pesa, a bank or a card. Your order is confirmed once the payment goes through.")
                : t("Your order, recipient details, and attached message are saved securely. No payment is taken online yet.")}</p>
            </form>
          </section>
        </div>
      )}

      {composerOpen && checkoutOpen && !bagEmpty && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeComposer();
        }}>
          <section className="composer modal-card" aria-labelledby="composer-title">
            <button type="button" className="close-button modal-close" onClick={closeComposer} aria-label={t("Close")}>×</button>
            {!gift ? (
              <>
                <div className="composer-intro">
                  <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("A keepsake, from you")}</p>
                  <h2 id="composer-title">{t("Add a little")}<br /><em>{t("you")}</em> {t("to their gift.")}</h2>
                  <p>{t("Record a short video or voice note right here, or upload one from your files. Then choose when and how they can open it. They can send you a thank-you back.")}</p>
                </div>
                <form className="gift-form" onSubmit={createGift} noValidate>
                  <label className="field-label">{t("Their name")} <span>{t("OPTIONAL")}</span>
                    <input value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder={delivery.recipientName || t("Who is this little surprise for?")} maxLength={limits.recipientName.max} />
                  </label>
                  <label className="field-label">{t("Your note")} <span>{t("OPTIONAL")}</span>
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      onBlur={(event) => {
                        // Finished writing: offer songs, unless they went straight to "Review message".
                        const next = event.relatedTarget as HTMLElement | null;
                        if (next?.closest?.('button[type="submit"]')) return;
                        offerSongsFor(event.target.value);
                      }}
                      placeholder={t("A few words to go with your message...")} rows={2} maxLength={limits.giftNote.max} {...giftForm.field("note", "gift")} />
                    <CharacterCount value={note} max={limits.giftNote.max} />
                    <FieldError idPrefix="gift" name="note" message={giftForm.errors.note} />
                  </label>
                  {wordCards.length > 0 && (
                    <div className="note-word-cards">
                      <span>{t("Or use words from a card:")}</span>
                      <div>
                        {wordCards.map((card) => (
                          <button
                            type="button"
                            key={card.id}
                            className={`note-word-chip feeling-${card.colour}${note === card.note ? " selected" : ""}`}
                            aria-pressed={note === card.note}
                            title={card.note}
                            onClick={() => { setNote(card.note); offerSongsFor(card.note); }}
                          >
                            {card.symbol && <span aria-hidden="true">{card.symbol}</span>} <b lang="am">{card.word}</b>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <SongSuggestions
                    note={note}
                    recipient={(recipient.trim() || delivery.recipientName.trim()).split(" ")[0] || ""}
                    songs={musicCards}
                    selectedId={selectedSong?.id}
                    lang={lang}
                    t={t}
                    onChoose={(song) => setSelectedSong(song)}
                  />
                  {musicCards.length > 0 && (
                    <div className="composer-song">
                      <span className="composer-song-label">{t("Send a song")} <small>{t("OPTIONAL")}</small></span>
                      {selectedSong ? (
                        <div className="composer-song-chosen">
                          <div className="composer-song-title">
                            <SongPhoto song={selectedSong} />
                            <span><b>{selectedSong.title}</b>{selectedSong.artist && <small>{selectedSong.artist}</small>}</span>
                            <button type="button" className="text-button" onClick={() => setSongChooser("pick")}>{t("Change")}</button>
                            <button type="button" className="text-button" onClick={() => chooseSong(null)}>{t("Remove")}</button>
                          </div>
                          <SongPlayer key={selectedSong.id} src={musicAudioUrl(selectedSong)} title={selectedSong.title} playLabel={t("Play")} pauseLabel={t("Pause")} preload="metadata" />
                        </div>
                      ) : (
                        <button type="button" className="composer-song-add" onClick={() => setSongChooser("pick")}>
                          <span aria-hidden="true">🎵</span>
                          <span><b>{t("Add a song for {name}", { name: (recipient.trim() || delivery.recipientName.trim()).split(" ")[0] || t("them") })}</b><small>{t("They hear it with the lyrics when they open your gift.")}</small></span>
                          <span aria-hidden="true">↗</span>
                        </button>
                      )}
                      {selectedSong && !mediaFile && <small className="composer-song-hint">{t("With a song, your own video or voice note is optional. Add one too if you like.")}</small>}
                    </div>
                  )}
                  <div className={`media-picker${giftForm.errors.media ? " invalid" : ""}`}>
                    <label className="upload-field">
                      <input type="file" accept="video/*,audio/*" onChange={handleMediaChange} {...giftForm.field("media", "gift")} />
                      <span className="upload-icon">↑</span>
                      <span><b>{mediaFile ? mediaFile.name : t("Upload a video or voice file")}</b><small>{mediaFile ? `${mediaFile.type.startsWith("video/") ? t("Video") : t("Audio")} · ${formatBytes(mediaFile.size)}` : t("From your phone or computer · MP4, MOV, WEBM, MP3, M4A · up to 2 MB")}</small></span>
                      <span className="upload-action">{mediaFile ? t("Change") : t("Browse")}</span>
                    </label>
                    {!mediaFile && (
                      <div className="recorder-row">
                        <MessageRecorder kind="video" onRecorded={acceptMediaFile} />
                        <MessageRecorder kind="audio" onRecorded={acceptMediaFile} />
                      </div>
                    )}
                    {mediaPreview && mediaFile && (
                      <div className="media-preview">
                        {mediaFile.type.startsWith("video/")
                          ? <video src={mediaPreview} controls playsInline preload="metadata" />
                          : <audio src={mediaPreview} controls preload="metadata" />}
                        <button type="button" className="text-button" onClick={() => acceptMediaFile(null)}>{t("Remove")}</button>
                      </div>
                    )}
                    <FieldError idPrefix="gift" name="media" message={giftForm.errors.media || (formError && !mediaFile ? formError : "")} />
                  </div>
                  <div className="form-pair">
                    <DateField label={t("Opens on")} value={unlockAt.slice(0, 10)} min={localDateTimeValue(new Date()).slice(0, 10)} invalid={Boolean(giftForm.errors.unlockAt)} describedBy={giftForm.errors.unlockAt ? "gift-unlockAt-error" : undefined}
                      onChange={(day) => setUnlockAt(day ? `${day}T${unlockAt.slice(11, 16) || "09:00"}` : "")} />
                    <div className="field-label">
                      <label htmlFor="gift-unlock-time">{t("Time")}</label>
                      <input id="gift-unlock-time" type="time" value={unlockAt.slice(11, 16)} disabled={!unlockAt} onChange={(event) => { if (event.target.value) setUnlockAt(`${unlockAt.slice(0, 10)}T${event.target.value}`); }} />
                      <span className="preset-row">
                        <button type="button" onClick={() => setUnlockAt(unlockPreset("soon"))}>{t("On arrival")}</button>
                        <button type="button" onClick={() => setUnlockAt(unlockPreset("tomorrow"))}>{t("Tomorrow 9:00")}</button>
                        <button type="button" onClick={() => setUnlockAt(unlockPreset("weekend"))}>{t("Saturday")}</button>
                      </span>
                      <FieldError idPrefix="gift" name="unlockAt" message={giftForm.errors.unlockAt} />
                    </div>
                  </div>
                  {formError && (mediaFile || selectedSong) && <p className="form-error" role="alert">{formError}</p>}
                  <button className="button button-dark form-submit" type="submit">{t("Review message")} <span>↗</span></button>
                  <p className="privacy-note">{booking ? t("It opens at the service: they get the gift, scan its QR card and type the code we text to their phone.") : t("It opens only after delivery: they scan the QR card and type the code we text to their phone.")}</p>
                </form>
              </>
            ) : (
              <div className="gift-created">
                <p className="eyebrow"><span className="eyebrow-mark">✳</span> {t("Ready to attach to their gift")}</p>
                <h2>{t("Made with")} <em>{t("love.")}</em></h2>
                <p className="created-description">{t("Attach this message to your order. Its QR is created after you place the gift order.")}</p>
                <div className="staged-gift-summary">
                  <b>{[gift.mediaName, gift.songTitle ? `♪ ${gift.songTitle}` : ""].filter(Boolean).join(" + ")}</b>
                  <span>{t("For {name}", { name: gift.recipient || delivery.recipientName || t("your recipient") })}</span>
                  <span>{t("Opens {date}", { date: showMoment(gift.unlockAt, lang, calendar) })}</span>
                  <span>{booking ? t("They open it at the service, with the QR card on the gift") : !notifyRecipient ? t("No SMS: it stays a complete surprise") : t("We'll text them when it's on its way, with a link to confirm where to deliver it")}</span>
                </div>
                <div className="created-actions">
                  <button type="button" className="button button-outline" onClick={() => setGift(null)}>{t("Edit")}</button>
                  {checkoutOpen && <button type="button" className="button button-dark" onClick={attachGiftToOrder}>{t("Attach to this order")} <span>✓</span></button>}
                </div>
                <p className="privacy-note">{t("The gift QR is created after you place the order and can be printed from the order in Admin.")}</p>
              </div>
            )}
          </section>
          {songSuggestNote !== null && (
            <SongSuggestPopup
              note={songSuggestNote}
              recipientName={recipient.trim() || delivery.recipientName.trim()}
              songs={musicCards}
              selectedId={selectedSong?.id}
              lang={lang}
              t={t}
              onChoose={(song) => { chooseSong(song); setSongSuggestNote(null); }}
              onBrowse={() => { setSongSuggestNote(null); setSongChooser("pick"); }}
              onClose={() => setSongSuggestNote(null)}
            />
          )}
          {songChooser && (
            <SongChooser
              songs={musicCards}
              categories={songCategories}
              recipientName={recipient.trim() || delivery.recipientName.trim()}
              stage={songChooser}
              selectedId={selectedSong?.id}
              lang={lang}
              t={t}
              onChoose={(song) => { chooseSong(song); setSongChooser(null); }}
              onSkip={() => setSongChooser(null)}
            />
          )}
        </div>
      )}
    </main>
    </LookWords>
  );
}
