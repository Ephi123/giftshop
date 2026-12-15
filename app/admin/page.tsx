"use client";

import { formatMoney } from "../lib/money";
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useSession } from "next-auth/react";
import SiteHeader from "../components/SiteHeader";
import GiftQrCard from "../components/GiftQrCard";
import WordCardsAdmin from "./WordCardsAdmin";
import MusicCardsAdmin from "./MusicCardsAdmin";
import GiftFitFields from "./GiftFitFields";
import { checkGiftFit, describeGiftFit, everyone, type GiftFit } from "../lib/giftFinder";
import PackagesAdmin from "./PackagesAdmin";
import AdminSales from "./AdminSales";
import OwnerSales from "./OwnerSales";
import Withdrawals, { withdrawalKinds } from "./Withdrawals";
import type { AdminAttention } from "../lib/adminAttention";
import ChargesAdmin from "./ChargesAdmin";
import HolidaySaleAdmin from "./HolidaySaleAdmin";
import ServicesAdmin from "./ServicesAdmin";
import ShopOwnersAdmin from "./ShopOwnersAdmin";
import ReportsAdmin from "./ReportsAdmin";
import { bookingTime } from "../lib/services";
import ProductMedia from "../components/ProductMedia";
import ProductPictures, { MAX_VIEWS, pictureFileTypes } from "./ProductPictures";
import { uploadPicture } from "./uploadPicture";
import { useTurnGif } from "./useTurnGif";
import { isUploadedFile, isUploadedMedia, isVideoSource } from "../lib/productMedia";
import OrderTracking from "../components/OrderTracking";
import { CharacterCount, FieldError, FieldHint, PasswordInput, PasswordStrengthMeter, SubmitButton, useFormValidation } from "../components/form";
import {
  firstError,
  hasErrors,
  limits,
  validateAdminUser,
  validateDeliveryAccount,
  validateOrderUpdate,
  validateProduct,
} from "../lib/validation";
import type { FieldErrors, OrderUpdateFields } from "../lib/validation";
import {
  formatPrice,
  getProductStock,
  sortProductsByNewest,
  deliveryMapLink,
} from "../lib/shop";
import type { OrderStatus, Product, ProductColor, ShopOrder } from "../lib/shop";
import { adminAreas, canAdmin, isFullAdmin, type AdminArea } from "../lib/adminAccess";
import { formatQuantity, lineTotal, quantityStep, roundQuantity, soldByKg } from "../lib/units";
import { notificationLink, notificationPlace } from "../lib/notificationLinks";

type ProductDraft = {
  name: string;
  category: string;
  price: string;
  stockQuantity: string;
  /** "kg": price is per kg and stock is in kg. */
  saleUnit: "piece" | "kg";
  /** Step customers buy in, for kg products: "0.25", "0.5" or "1". */
  unitStep: string;
  description: string;
  image: string;
  color: string;
  tag: string;
  /** Who it is a good gift for. */
  fit: GiftFit;
  /** Pictures from other sides. */
  views: string[];
  colors: ProductColor[];
  sizes: string;
};

type OrderDraft = {
  status: Exclude<OrderStatus, "Delivered">;
  trackingNumber: string;
  driverId: string;
};

type DeliveryAccountDraft = { name: string; email: string; phone: string; password: string };
type DeliveryPerson = { id: string; name: string; phone: string; active: boolean };
type AdminUserRole = "customer" | "admin" | "delivery" | "service_owner" | "shop_owner";
type AdminUser = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  phoneVerified: boolean;
  mustChangePassword: boolean;
  status: "active" | "suspended" | "deleted";
  deliveryActive: boolean | null;
  createdAt: string;
  roles: AdminUserRole[];
  /** For an admin: the parts of Admin they may use; null for a full admin. */
  adminAreas: AdminArea[] | null;
};
/** adminAreas left out: unchanged. */
type AdminUserDraft = { name: string; roles: AdminUserRole[]; adminAreas?: AdminArea[] | null };
type UserAction = "reset-password" | "suspend" | "restore" | "delete";
// The admin bell's icons: what kind of news it is.
const adminIcons: Record<string, string> = {
  order_placed: "✳", order_status_updated: "→", delivery_completed: "✓", gift_opened: "♥", gift_replied: "✉", service_done: "🎀",
  product_submitted: "🛍", service_submitted: "🎀", shop_documents_submitted: "📄", service_documents_submitted: "📄", documents_submitted: "📄",
  shop_withdrawal_requested: "💸", service_withdrawal_requested: "💸", withdrawal_requested: "💸",
  shop_policy_agreed: "✍", service_policy_agreed: "✍", shop_id_flagged: "⚠", service_id_flagged: "⚠",
  shop_rating_low: "☆", service_rating_low: "☆", shop_sold_out: "📦", owner_reported: "⚑",
};

type AdminNotification = { id: string; orderId: string | null; eventType?: string; forRole?: string | null; message: string; createdAt: string; readAt: string | null };
const emptyDraft: ProductDraft = {
  name: "",
  category: "",
  price: "",
  stockQuantity: "",
  saleUnit: "piece",
  unitStep: "1",
  description: "",
  image: "",
  color: "#e8e9df",
  tag: "",
  fit: everyone,
  views: [],
  colors: [],
  sizes: "",
};
const emptyDeliveryAccount: DeliveryAccountDraft = { name: "", email: "", phone: "", password: "" };

const maxProductImageCharacters = 2_000_000;
const productsPerPage = 8;
const usersPerPage = 10;
type AdminTab = "orders" | "products" | "packages" | "services" | "shop-owners" | "withdrawals" | "reports" | "delivery" | "users" | "sales" | "shipping" | "holiday-sale" | "cards" | "music";
/** Which part of admin access each tab needs, in the order the tabs are shown. */
const tabArea: Record<AdminTab, AdminArea> = {orders:"orders", products:"catalog", packages:"catalog", services:"services", "shop-owners":"shops", withdrawals:"shops", reports:"reports", delivery:"orders", users:"users", sales:"sales", shipping:"settings", "holiday-sale":"settings", cards:"catalog", music:"catalog"};

const statuses: Exclude<OrderStatus, "Delivered">[] = ["Placed", "Processing", "Shipped"];

function draftFromProduct(product: Product): ProductDraft {
  return {
    name: product.name,
    category: product.category,
    price: String(product.price),
    stockQuantity: String(getProductStock(product)),
    saleUnit: soldByKg(product) ? "kg" : "piece",
    unitStep: String(quantityStep(product)),
    description: product.description,
    image: product.image,
    color: product.color,
    tag: product.tag || "",
    fit: product.fit ?? everyone,
    views: product.gallery || [],
    colors: product.colors?.map((option) => ({
      ...option,
      ...(option.images ? { images: [...option.images] } : {}),
    })) || [],
    sizes: product.sizes?.join(", ") || "",
  };
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function isImageSource(value: string) {
  return isHttpUrl(value) || isUploadedFile(value) || /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value);
}

export default function AdminPage() {
  const { data: session, status: authStatus } = useSession();
  const googleOAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true";
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [deliveryPeople, setDeliveryPeople] = useState<DeliveryPerson[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [userDrafts, setUserDrafts] = useState<Record<string, AdminUserDraft>>({});
  const [usersTotal, setUsersTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [usersLoading, setUsersLoading] = useState(false);
  const [savingUserId, setSavingUserId] = useState("");
  const [userActionId, setUserActionId] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState<{ userId: string; value: string } | null>(null);
  const [siteOrigin, setSiteOrigin] = useState("");
  const [orderDrafts, setOrderDrafts] = useState<Record<string, OrderDraft>>({});
  const [activeTab, setActiveTab] = useState<AdminTab>("orders");
  // A limited admin sees only the parts of Admin they were given.
  // Withdrawals: shop owners' ones need the shops part, service owners' ones the services part.
  const allowedTab = (tab: AdminTab) => tab === "withdrawals"
    ? canAdmin(session?.user, "shops") || canAdmin(session?.user, "services")
    : canAdmin(session?.user, tabArea[tab]);
  const can = (area: AdminArea) => canAdmin(session?.user, area);
  const firstTab = (Object.keys(tabArea) as AdminTab[]).find(allowedTab);
  useEffect(() => {
    if (firstTab && !allowedTab(activeTab)) setActiveTab(firstTab);
  });
  // What waits for an admin: the "Needs you" counts and the numbers on the tabs. Checked again
  // every 30 seconds, when the tab changes, when the window comes back, and after each action.
  const [attention, setAttention] = useState<AdminAttention>({});
  const loadAttention = useCallback(() => {
    void fetch("/api/admin/attention", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<AdminAttention> : null))
      .then((counts) => { if (counts) setAttention(counts); })
      .catch(() => undefined);
  }, []);
  const isAdminUser = Boolean(session?.user?.roles?.includes("admin"));
  useEffect(() => {
    if (!isAdminUser) return;
    loadAttention();
    const timer = window.setInterval(loadAttention, 30_000);
    window.addEventListener("focus", loadAttention);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", loadAttention); };
  }, [isAdminUser, loadAttention, activeTab]);
  const sum = (...values: (number | undefined)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
  const openReports = attention.reportsOpen ?? 0;
  const waitingWithdrawals = sum(attention.shopWithdrawals, attention.serviceWithdrawals);
  const needs: { key: string; label: string; count: number; tab: AdminTab }[] = [
    ...(attention.servicesWaiting !== undefined ? [{ key: "services", label: "Services to approve", count: attention.servicesWaiting, tab: "services" as const }] : []),
    ...(attention.servicePapers !== undefined ? [{ key: "service-papers", label: "Service owners' papers", count: attention.servicePapers, tab: "services" as const }] : []),
    ...(attention.productsWaiting !== undefined ? [{ key: "products", label: "Shop products to approve", count: attention.productsWaiting, tab: "shop-owners" as const }] : []),
    ...(attention.shopPapers !== undefined ? [{ key: "shop-papers", label: "Shop owners' papers", count: attention.shopPapers, tab: "shop-owners" as const }] : []),
    ...(attention.shopWithdrawals !== undefined || attention.serviceWithdrawals !== undefined ? [{ key: "withdrawals", label: "Withdrawals to send", count: waitingWithdrawals, tab: "withdrawals" as const }] : []),
    ...(attention.reportsOpen !== undefined ? [{ key: "reports", label: "Reports to answer", count: openReports, tab: "reports" as const }] : []),
  ];
  const needsTotal = needs.reduce((total, item) => total + item.count, 0);
  const [productPage, setProductPage] = useState(1);
  const [printingOrderId, setPrintingOrderId] = useState("");
  // Orders whose live tracking panel is open.
  const [trackingOpen, setTrackingOpen] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  const editedProduct = products.find((product) => product.id === editingId);
  const turnGif = useTurnGif(
    [draft.image, ...draft.views],
    editedProduct ? { pictures: [editedProduct.image, ...(editedProduct.gallery || [])], animation: editedProduct.animation } : null,
  );
  const [uploadingImages, setUploadingImages] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [deliveryAccount, setDeliveryAccount] = useState<DeliveryAccountDraft>(emptyDeliveryAccount);
  const [creatingDeliveryAccount, setCreatingDeliveryAccount] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingOrderId, setSavingOrderId] = useState("");
  const [orderErrors, setOrderErrors] = useState<Record<string, FieldErrors<OrderUpdateFields>>>({});
  const [userErrors, setUserErrors] = useState<Record<string, string>>({});
  const [orderFilter, setOrderFilter] = useState<"open" | "all" | "delivered">("open");
  const productSizes = Array.from(new Set(draft.sizes.split(",").map((size) => size.trim()).filter(Boolean)));
  const productForm = useFormValidation(
    {
      name: draft.name,
      category: draft.category,
      price: draft.price,
      stockQuantity: draft.stockQuantity,
      saleUnit: draft.saleUnit,
      description: draft.description,
      image: draft.image,
      galleryUrls: draft.views.filter((image) => !isUploadedMedia(image)),
      colors: draft.colors.map((option) => ({ name: option.name, hex: option.hex, images: (option.images || []).map((image) => image.startsWith("data:") ? "data:image/jpeg;base64,x" : image) })),
      sizes: productSizes,
      tag: draft.tag,
    },
    validateProduct,
  );
  const deliveryAccountForm = useFormValidation(deliveryAccount, validateDeliveryAccount);
  // Search and filters for each admin list.
  const [productSearch, setProductSearch] = useState("");
  const [productCategory, setProductCategory] = useState("");
  const [productStock, setProductStock] = useState<"all" | "low" | "out">("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderPayment, setOrderPayment] = useState<"all" | "paid" | "unpaid" | "pending" | "cancelled">("all");
  // The order a notification (or a ?order= link) asked to show; found once the orders are in.
  const [focusOrder, setFocusOrder] = useState("");
  // Arriving from a notification pop-up (/admin?tab=…&order=…): open that place once signed in.
  const adminReady = authStatus === "authenticated" && Boolean(session?.user?.roles.includes("admin"));
  useEffect(() => {
    if (adminReady) showAdminPlace(new URL(window.location.href).searchParams);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminReady]);
  useEffect(() => {
    if (!focusOrder) return;
    const order = orders.find((item) => item.id === focusOrder);
    if (!order) return;
    setOrderSearch(order.orderNumber);
    setFocusOrder("");
    window.setTimeout(() => document.getElementById(`admin-order-${order.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [focusOrder, orders]);
  const [userSearch, setUserSearch] = useState("");
  const [userQuery, setUserQuery] = useState(""); // what the users list was last searched for
  const [userRole, setUserRole] = useState<"" | AdminUserRole>("");
  const [driverSearch, setDriverSearch] = useState("");
  const shownOrders = useMemo(() => {
    const words = orderSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const digits = orderSearch.replace(/\D/g, "");
    return orders.slice()
      .filter((order) => orderFilter === "all" || (order.status === "Delivered") === (orderFilter === "delivered"))
      .filter((order) => orderPayment === "all" || order.paymentStatus === orderPayment)
      .filter((order) => {
        if (!words.length) return true;
        const text = [
          order.orderNumber, order.status, order.customer.name, order.customer.email || "", order.customer.phone || "",
          order.delivery?.recipientName || "", order.delivery?.phone || "", order.delivery?.city || "",
          order.delivery?.region || "", order.delivery?.addressLine1 || "", order.trackingNumber || "",
          ...order.items.map((item) => item.name), order.service?.businessName || "",
        ].join(" ").toLowerCase();
        // Phone numbers match however they're typed (0911…, +251 911…).
        const phones = [order.customer.phone || "", order.delivery?.phone || ""].map((phone) => phone.replace(/\D/g, "")).join(" ");
        return words.every((word) => text.includes(word)) || (digits.length >= 4 && phones.includes(digits.replace(/^0/, "")));
      })
      .sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt));
  }, [orders, orderFilter, orderPayment, orderSearch]);
  const productCategories = useMemo(() => Array.from(new Set(products.map((product) => product.category))).sort(), [products]);
  const sortedProducts = useMemo(() => {
    const words = productSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return sortProductsByNewest(products).filter((product) => {
      const stock = getProductStock(product);
      if (productCategory && product.category !== productCategory) return false;
      if (productStock === "low" && !(stock > 0 && stock <= 3)) return false;
      if (productStock === "out" && stock !== 0) return false;
      const text = [product.name, product.category, product.description, product.tag || ""].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [products, productSearch, productCategory, productStock]);
  const productPageCount = Math.max(1, Math.ceil(sortedProducts.length / productsPerPage));
  const visibleProducts = sortedProducts.slice(
    (productPage - 1) * productsPerPage,
    productPage * productsPerPage,
  );
  const firstVisibleProduct = sortedProducts.length ? (productPage - 1) * productsPerPage + 1 : 0;
  const lastVisibleProduct = Math.min(productPage * productsPerPage, sortedProducts.length);
  const pageWindowStart = Math.max(1, Math.min(productPage - 2, productPageCount - 4));
  const visiblePageNumbers = Array.from(
    { length: Math.min(5, productPageCount) },
    (_, index) => pageWindowStart + index,
  );
  const userPageCount = Math.max(1, Math.ceil(usersTotal / usersPerPage));
  const userPageWindowStart = Math.max(1, Math.min(userPage - 2, userPageCount - 4));
  const visibleUserPageNumbers = Array.from(
    { length: Math.min(5, userPageCount) },
    (_, index) => userPageWindowStart + index,
  );

  useEffect(() => {
    if (productPage > productPageCount) setProductPage(productPageCount);
  }, [productPage, productPageCount]);

  useEffect(() => {
    setSiteOrigin(window.location.origin);
    if (authStatus !== "authenticated" || !session?.user?.roles.includes("admin")) return;
    if (canAdmin(session.user, "catalog")) void fetch("/api/products?admin=1")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          throw new Error(
            typeof result === "object" && result !== null && "error" in result &&
              typeof result.error === "string"
              ? result.error
              : "The product catalog could not be loaded.",
          );
        }
        if (!Array.isArray(result)) throw new Error("The product catalog response was invalid.");
        setProducts(result as Product[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "The product catalog could not be loaded.");
      });
    if (canAdmin(session.user, "orders")) void fetch("/api/orders")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Orders could not be loaded.");
        if (!Array.isArray(result)) throw new Error("The orders response was invalid.");
        setOrders(result as ShopOrder[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Orders could not be loaded.");
      });
    if (canAdmin(session.user, "orders")) void fetch("/api/delivery/people")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Delivery people could not be loaded.");
        if (!Array.isArray(result)) throw new Error("The delivery people response was invalid.");
        setDeliveryPeople(result as DeliveryPerson[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Delivery people could not be loaded.");
      });
    void fetch("/api/notifications")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          const message = typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string" ? result.error : "Admin notifications could not be loaded.";
          throw new Error(message);
        }
        if (!Array.isArray(result)) throw new Error("The notifications response was invalid.");
        setNotifications(result as AdminNotification[]);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Admin notifications could not be loaded.");
      });
  }, [authStatus, session]);

  // Stay up to date by itself: every 30 s, check for new notifications (driver
  // accepted, nearly there, arrived, delivered, opened…) and refresh the orders.
  const newestNotification = notifications[0]?.id;
  useEffect(() => {
    if (authStatus !== "authenticated" || !session?.user?.roles.includes("admin")) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/notifications", { cache: "no-store" });
        const result: unknown = await response.json();
        if (!response.ok || !Array.isArray(result)) return;
        const latest = result as AdminNotification[];
        if (latest[0]?.id === newestNotification) return;
        setNotifications(latest);
        if (!canAdmin(session?.user, "orders")) return;
        const refreshed = await fetch("/api/orders", { cache: "no-store" });
        const nextOrders: unknown = await refreshed.json();
        if (refreshed.ok && Array.isArray(nextOrders)) setOrders(nextOrders as ShopOrder[]);
      } catch {
        // Try again on the next tick.
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [authStatus, session?.user?.roles, newestNotification]);

  useEffect(() => {
    if (activeTab !== "users" || authStatus !== "authenticated" ||
        !session?.user?.roles.includes("admin")) return;
    let active = true;
    setUsersLoading(true);
    void fetch(`/api/admin/users?page=${userPage}&pageSize=${usersPerPage}&q=${encodeURIComponent(userQuery)}&role=${userRole}`)
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          const message = typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string" ? result.error : "User accounts could not be loaded.";
          throw new Error(message);
        }
        if (
          typeof result !== "object" || result === null ||
          !("users" in result) || !Array.isArray(result.users) ||
          !("total" in result) || typeof result.total !== "number"
        ) throw new Error("The user list response was invalid.");
        const nextUsers = result.users as AdminUser[];
        if (!active) return;
        setUsers(nextUsers);
        setUsersTotal(result.total);
        setUserDrafts((current) => {
          const next = { ...current };
          for (const user of nextUsers) {
            if (!next[user.id]) next[user.id] = { name: user.name, roles: user.roles };
          }
          return next;
        });
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "User accounts could not be loaded.");
      })
      .finally(() => {
        if (active) setUsersLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, authStatus, session?.user?.id, session?.user?.roles, userPage, userQuery, userRole]);

  // Search users a moment after typing stops, from the first page.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (userSearch.trim() !== userQuery) {
        setUserPage(1);
        setUserQuery(userSearch.trim());
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [userSearch, userQuery]);

  useEffect(() => {
    if (userPage > userPageCount) setUserPage(userPageCount);
  }, [userPage, userPageCount]);

  function startNewProduct() {
    setEditingId("");
    setDraft(emptyDraft);
    productForm.reset();
    setError("");
    setProductPage(1);
    setActiveTab("products");
    document.querySelector("#product-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function editProduct(product: Product) {
    setEditingId(product.id);
    setDraft(draftFromProduct(product));
    productForm.reset();
    setError("");
    document.querySelector("#product-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function handleImageUpload(
    event: ChangeEvent<HTMLInputElement>,
    index: number,
  ) {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (files.length === 0) return;
    if (files.length > 8) {
      setError("Upload up to 8 files at a time.");
      return;
    }
    void addImageFiles(files, { type: "color", index });
  }

  async function addImageFiles(
    files: File[],
    target: { type: "main" } | { type: "view" } | { type: "color"; index: number },
  ) {
    if (target.type === "view" && draft.views.length + files.length > MAX_VIEWS) {
      const left = MAX_VIEWS - draft.views.length;
      setError(`You can add ${left} more picture${left === 1 ? "" : "s"} from other sides.`);
      return;
    }
    setUploadingImages(true);
    setError("");
    try {
      const images: string[] = [];
      for (const file of files) images.push(await uploadPicture(file));
      setDraft((current) => {
        if (target.type === "main") return { ...current, image: images[0] };
        if (target.type === "view") return { ...current, views: Array.from(new Set([...current.views, ...images])) };
        return {
          ...current,
          colors: current.colors.map((option, index) =>
            index === target.index
              ? { ...option, images: [...(option.images || []), ...images] }
              : option,
          ),
        };
      });
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "The selected files couldn't be prepared.",
      );
    } finally {
      setUploadingImages(false);
    }
  }

  function updateColor(index: number, changes: Partial<ProductColor>) {
    setDraft((current) => ({
      ...current,
      colors: current.colors.map((option, optionIndex) =>
        optionIndex === index ? { ...option, ...changes } : option,
      ),
    }));
  }

  function removeColorImage(colorIndex: number, imageIndex: number) {
    setDraft((current) => ({
      ...current,
      colors: current.colors.map((option, optionIndex) =>
        optionIndex === colorIndex
          ? { ...option, images: (option.images || []).filter((_, index) => index !== imageIndex) }
          : option,
      ),
    }));
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!productForm.check(event)) {
      setError("Please fix the highlighted product details.");
      return;
    }
    const price = Number(draft.price);
    const stockQuantity = draft.saleUnit === "kg" ? roundQuantity(Number(draft.stockQuantity)) : Number(draft.stockQuantity);
    const colorsWithImages: ProductColor[] = [];
    const colorNames = new Set<string>();
    for (const option of draft.colors) {
      const name = option.name.trim();
      const normalizedName = name.toLowerCase();
      if (!name || !/^#[0-9a-f]{6}$/i.test(option.hex) || colorNames.has(normalizedName)) {
        setError("Give each color a unique name and choose its color swatch.");
        return;
      }
      colorNames.add(normalizedName);
      const images = (option.images || []).map((image) => image.trim()).filter(Boolean);
      if (images.some((image) => !isImageSource(image))) {
        setError(`Each ${name} image must be an http or https URL or an uploaded photo, GIF or video.`);
        return;
      }
      colorsWithImages.push(images.length ? { name, hex: option.hex, images } : { name, hex: option.hex });
    }
    if (!draft.image) {
      setError("Add a main picture for the product.");
      return;
    }
    const gallery = draft.views.filter((image) => image !== draft.image);
    const inlineImages = [
      draft.image,
      ...gallery,
      ...colorsWithImages.flatMap((option) => option.images || []),
    ].filter((image) => image.startsWith("data:image/"));
    if (inlineImages.reduce((total, image) => total + image.length, 0) > maxProductImageCharacters) {
      setError("These uploaded photos exceed this browser's per-product storage limit. Remove some or use smaller images.");
      return;
    }
    const sizes = Array.from(new Set(draft.sizes.split(",").map((size) => size.trim()).filter(Boolean)));
    const product: Product = {
      id: editingId || crypto.randomUUID(),
      createdAt:
        products.find((current) => current.id === editingId)?.createdAt ||
        new Date(0).toISOString(),
      name: draft.name.trim(),
      category: draft.category.trim(),
      price,
      stockQuantity,
      ...(draft.saleUnit === "kg" ? { saleUnit: "kg" as const, unitStep: Number(draft.unitStep) } : {}),
      description: draft.description.trim(),
      image: draft.image,
      color: draft.color,
      ...(draft.tag.trim() ? { tag: draft.tag.trim() } : {}),
      fit: draft.fit,
      ...(gallery.length ? { gallery } : {}),
      ...(colorsWithImages.length ? { colors: colorsWithImages } : {}),
      ...(sizes.length ? { sizes } : {}),
    };
    const checkedFit = checkGiftFit(draft.fit);
    if ("error" in checkedFit) {
      setError(checkedFit.error);
      return;
    }
    setSavingProduct(true);
    try {
      const animation = await turnGif.save();
      if (animation) product.animation = animation;
      const response = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(product),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "The product could not be saved.";
        throw new Error(message);
      }
      const catalogResponse = await fetch("/api/products?admin=1");
      if (!catalogResponse.ok) throw new Error("Product saved, but the catalog could not be refreshed.");
      const catalog: unknown = await catalogResponse.json();
      if (!Array.isArray(catalog)) throw new Error("The refreshed product catalog response was invalid.");
      setProducts(catalog as Product[]);
      if (!editingId) setProductPage(1);
      setEditingId("");
      setDraft(emptyDraft);
      productForm.reset();
      setError("");
      setNotice(editingId ? "Product updated." : "Product added to the catalog.");
      window.setTimeout(() => setNotice(""), 2600);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The product couldn't be saved.");
    } finally {
      setSavingProduct(false);
    }
  }

  function deleteProduct(product: Product) {
    if (!window.confirm(`Remove "${product.name}" from the catalog?`)) return;
    void fetch(`/api/products?id=${encodeURIComponent(product.id)}`, { method: "DELETE" })
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "The product could not be removed.";
          throw new Error(message);
        }
        setProducts((current) => current.filter((item) => item.id !== product.id));
      if (editingId === product.id) {
        setEditingId("");
        setDraft(emptyDraft);
      }
      setNotice("Product removed from the catalog.");
      window.setTimeout(() => setNotice(""), 2600);
      })
      .catch((deleteError: unknown) => {
        setError(deleteError instanceof Error ? deleteError.message : "The product couldn't be removed.");
      });
  }

  function getOrderDraft(order: ShopOrder): OrderDraft {
    return orderDrafts[order.id] || {
      status: order.status === "Delivered" ? "Shipped" : order.status,
      trackingNumber: order.trackingNumber,
      driverId: order.deliveryPersonId || "",
    };
  }

  async function saveOrder(order: ShopOrder) {
    const changes = getOrderDraft(order);
    const errors = validateOrderUpdate({ status: changes.status, driverId: changes.driverId, trackingNumber: changes.trackingNumber });
    setOrderErrors((current) => ({ ...current, [order.id]: errors }));
    if (hasErrors(errors)) return;
    setSavingOrderId(order.id);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: changes.status,
          trackingNumber: changes.trackingNumber.trim(),
          deliveryPersonId: changes.driverId || null,
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "The delivery update could not be saved.";
        throw new Error(message);
      }

      const refreshed = await fetch("/api/orders");
      if (!refreshed.ok) throw new Error("Delivery details saved, but orders could not be refreshed.");
      const nextOrders: unknown = await refreshed.json();
      if (!Array.isArray(nextOrders)) throw new Error("The updated orders response was invalid.");
      setOrders(nextOrders as ShopOrder[]);
      setOrderDrafts((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
      setNotice(`${order.orderNumber} delivery details updated. The customer was notified.`);
      window.setTimeout(() => setNotice(""), 2600);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The delivery update could not be saved.");
    } finally {
      setSavingOrderId("");
    }
  }

  async function setDeliveryApproval(person: DeliveryPerson, active: boolean) {
    try {
      const response = await fetch("/api/delivery/people", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: person.id, active }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "Delivery approval could not be saved.";
        throw new Error(message);
      }
      setDeliveryPeople((current) => current.map((item) =>
        item.id === person.id ? { ...item, active } : item,
      ));
      setNotice(`${person.name} ${active ? "approved" : "deactivated"} for delivery.`);
    } catch (approvalError) {
      setError(approvalError instanceof Error ? approvalError.message : "Delivery approval could not be saved.");
    }
  }

  async function createDeliveryPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!deliveryAccountForm.check(event)) return;
    setCreatingDeliveryAccount(true);
    try {
      const response = await fetch("/api/delivery/people", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(deliveryAccount),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = typeof payload === "object" && payload !== null && "error" in payload &&
          typeof payload.error === "string" ? payload.error : "The delivery account could not be created.";
        throw new Error(message);
      }
      const result = payload as { account: { id: string; name: string; phone: string } };
      setDeliveryPeople((current) => [...current, { ...result.account, active: true }]);
      setDeliveryAccount(emptyDeliveryAccount);
      deliveryAccountForm.reset();
      setNotice("Delivery account created and activated. Share the temporary sign-in details securely; the person must change the password at first sign-in.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The delivery account could not be created.");
    } finally {
      setCreatingDeliveryAccount(false);
    }
  }

  async function saveUser(user: AdminUser) {
    const userDraft = userDrafts[user.id];
    if (!userDraft) return;
    setError("");
    const validation = validateAdminUser(userDraft);
    setUserErrors((current) => ({ ...current, [user.id]: firstError(validation) }));
    if (hasErrors(validation)) return;
    setSavingUserId(user.id);
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id, name: userDraft.name, roles: userDraft.roles,
          // Only a full admin may send admin access; a new admin with no choice is a full admin.
          ...(isFullAdmin(session?.user) && userDraft.roles.includes("admin") && userDraft.adminAreas !== undefined ? { adminAreas: userDraft.adminAreas } : {}),
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "The user account could not be updated.";
        throw new Error(message);
      }
      const updatedUser: AdminUser = {
        ...user,
        name: userDraft.name.trim(),
        roles: userDraft.roles,
        adminAreas: !userDraft.roles.includes("admin") ? null : userDraft.adminAreas !== undefined ? userDraft.adminAreas : user.roles.includes("admin") ? user.adminAreas : null,
        deliveryActive: userDraft.roles.includes("delivery"),
      };
      setUsers((current) => current.map((item) => item.id === user.id ? updatedUser : item));
      setUserDrafts((current) => ({ ...current, [user.id]: { name: updatedUser.name, roles: updatedUser.roles } }));
      setNotice(`${updatedUser.name}'s account access was updated.`);
      window.setTimeout(() => setNotice(""), 2600);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The user account could not be updated.");
    } finally {
      setSavingUserId("");
    }
  }

  async function performUserAction(user: AdminUser, action: UserAction) {
    const confirmations: Record<UserAction, string> = {
      "reset-password": `Reset ${user.name}'s password? A new temporary password will be shown once and must be shared securely.`,
      suspend: `Suspend ${user.name}'s account? They will lose access until an admin restores it.`,
      restore: `Restore ${user.name}'s account access?`,
      delete: `Delete ${user.name}'s account? Login/contact data will be removed, and the account cannot be restored. Order history will be retained.`,
    };
    if (!window.confirm(confirmations[action])) return;

    setError("");
    setTemporaryPassword(null);
    setUserActionId(user.id);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string" ? result.error : "The account action could not be completed.";
        throw new Error(message);
      }

      if (action === "reset-password") {
        if (
          typeof result !== "object" || result === null ||
          !("temporaryPassword" in result) || typeof result.temporaryPassword !== "string"
        ) throw new Error("The temporary password was not returned.");
        setUsers((current) => current.map((item) =>
          item.id === user.id ? { ...item, mustChangePassword: true } : item,
        ));
        setTemporaryPassword({ userId: user.id, value: result.temporaryPassword });
        setNotice("Temporary password created. Copy it now and share it through a secure channel.");
        return;
      }

      setUsers((current) => current.map((item) => item.id !== user.id ? item : {
        ...item,
        status: action === "suspend" ? "suspended" : action === "restore" ? "active" : "deleted",
        ...(action === "delete" ? {
          name: "Deleted account",
          email: null,
          phone: null,
          phoneVerified: false,
          roles: [],
          deliveryActive: false,
          mustChangePassword: true,
        } : {}),
      }));
      if (action === "delete") {
        setUserDrafts((current) => ({
          ...current,
          [user.id]: { name: "Deleted account", roles: [] },
        }));
      }
      setNotice(action === "suspend" ? "Account suspended." : action === "restore" ? "Account restored." : "Account deleted. Order history was retained.");
      window.setTimeout(() => setNotice(""), 3000);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The account action could not be completed.");
    } finally {
      setUserActionId("");
    }
  }

  /** Opens the place an admin address (/admin?tab=…&order=…) points to, without leaving the page. */
  function showAdminPlace(params: URLSearchParams) {
    const tab = params.get("tab") as AdminTab | null;
    const orderId = params.get("order");
    if (tab && tab in tabArea && allowedTab(tab)) setActiveTab(tab);
    if (orderId) {
      setActiveTab("orders");
      setOrderFilter("all");
      setOrderPayment("all");
      setFocusOrder(orderId);
    }
  }

  /** Opens what a notification is about: its tab or order here, or the page it belongs to. */
  function openAdminNotification(notification: AdminNotification) {
    if (!notification.readAt) void markAdminNotificationRead(notification);
    const link = notificationLink(notification, notificationPlace(notification, session?.user?.roles || []));
    const target = new URL(link, window.location.href);
    if (target.pathname !== window.location.pathname) {
      window.location.assign(link);
      return;
    }
    window.history.replaceState(null, "", link);
    showAdminPlace(target.searchParams);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function markAdminNotificationRead(notification: AdminNotification) {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: notification.id }),
      });
      if (!response.ok) throw new Error("This notification could not be marked as read.");
      setNotifications((current) => current.map((item) =>
        item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item,
      ));
      window.dispatchEvent(new Event("mesbo:notifications-changed"));
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "This notification could not be marked as read.");
    }
  }

  if (authStatus === "loading") {
    return <main className="portal-shell"><p className="eyebrow">Checking admin access…</p></main>;
  }
  if (!session?.user?.roles.includes("admin")) {
    return (
      <main className="portal-shell">
      <SiteHeader active="admin" />
        <section className="orders-empty">
          {session?.user?.mustChangePassword ? (
            <>
              <h1>Change your temporary password.</h1>
              <p>Admin access is locked until you set a new password in your account security settings.</p>
              <a className="button button-dark" href="/account/security">Update password <span>↗</span></a>
            </>
          ) : (
            <>
              <h1>{googleOAuthEnabled ? "Admin sign-in required." : "Admin access isn’t configured yet."}</h1>
              <p>{googleOAuthEnabled
                ? "Sign in with the allowlisted Google account or the initialized admin email/password account."
                : "Configure Google OAuth or initialize the allowlisted admin email/password account in .env.local."}</p>
              {googleOAuthEnabled && <a className="button button-dark" href="/account">Go to account <span>↗</span></a>}
            </>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="portal-shell admin-shell">
      <SiteHeader active="admin" />
      <section className="portal-hero admin-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> Shop management</p>
        <h1>Good things,<br /><em>behind the scenes.</em></h1>
        <p>Manage the product catalog, orders, stock, and delivery assignments.</p>
        {(can("orders") || can("catalog")) && <div className="admin-stats">
          {can("orders") && <>
            <div><b>{orders.filter((order) => order.status === "Placed").length}</b><span>New orders</span></div>
            <div><b>{orders.filter((order) => order.status === "Processing" || order.status === "Shipped").length}</b><span>In progress</span></div>
            <div><b>{orders.filter((order) => order.status === "Delivered").length}</b><span>Delivered</span></div>
          </>}
          {can("catalog") && <div><b>{products.filter((product) => getProductStock(product) <= 3).length}</b><span>Low stock</span></div>}
        </div>}
        {needs.length > 0 && (
          <div className="admin-needs" aria-label="Needs you">
            <p className="eyebrow">{needsTotal ? `Needs you · ${needsTotal}` : "Nothing waiting for you"}</p>
            <div>
              {needs.map((item) => (
                <button type="button" key={item.key} className={item.count ? "waiting" : ""} onClick={() => setActiveTab(item.tab)}>
                  <b>{item.count}</b><span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {session.user.adminAreas && <p className="admin-limited">Your admin access: {adminAreas.filter((area) => session.user.adminAreas?.includes(area.id)).map((area) => area.label).join(" · ")}</p>}
      </section>

      <section className="admin-workspace">
        <div className="admin-toolbar">
          <div className="admin-tabs" role="tablist" aria-label="Admin sections">
            {allowedTab("orders") && <button type="button" className={activeTab === "orders" ? "selected" : ""} onClick={() => setActiveTab("orders")} role="tab" aria-selected={activeTab === "orders"}>Orders <span>{orders.length}</span></button>}
            {allowedTab("products") && <button type="button" className={activeTab === "products" ? "selected" : ""} onClick={() => setActiveTab("products")} role="tab" aria-selected={activeTab === "products"}>Products <span>{products.length}</span></button>}
            {allowedTab("packages") && <button type="button" className={activeTab === "packages" ? "selected" : ""} onClick={() => setActiveTab("packages")} role="tab" aria-selected={activeTab === "packages"}>Packages</button>}
            {allowedTab("services") && <button type="button" className={activeTab === "services" ? "selected" : ""} onClick={() => setActiveTab("services")} role="tab" aria-selected={activeTab === "services"}>Services <span>{sum(attention.servicesWaiting, attention.servicePapers)}</span></button>}
            {allowedTab("shop-owners") && <button type="button" className={activeTab === "shop-owners" ? "selected" : ""} onClick={() => setActiveTab("shop-owners")} role="tab" aria-selected={activeTab === "shop-owners"}>Shop owners <span>{sum(attention.productsWaiting, attention.shopPapers)}</span></button>}
            {allowedTab("withdrawals") && <button type="button" className={activeTab === "withdrawals" ? "selected" : ""} onClick={() => setActiveTab("withdrawals")} role="tab" aria-selected={activeTab === "withdrawals"}>Withdrawals <span>{waitingWithdrawals}</span></button>}
            {allowedTab("reports") && <button type="button" className={activeTab === "reports" ? "selected" : ""} onClick={() => setActiveTab("reports")} role="tab" aria-selected={activeTab === "reports"}>Reports <span>{openReports}</span></button>}
            {allowedTab("delivery") && <button type="button" className={activeTab === "delivery" ? "selected" : ""} onClick={() => setActiveTab("delivery")} role="tab" aria-selected={activeTab === "delivery"}>Delivery people <span>{deliveryPeople.filter((person) => !person.active).length}</span></button>}
            {allowedTab("users") && <button type="button" className={activeTab === "users" ? "selected" : ""} onClick={() => { setUserPage(1); setActiveTab("users"); }} role="tab" aria-selected={activeTab === "users"}>Users <span>{usersTotal}</span></button>}
            {allowedTab("sales") && <button type="button" className={activeTab === "sales" ? "selected" : ""} onClick={() => setActiveTab("sales")} role="tab" aria-selected={activeTab === "sales"}>Sales</button>}
            {allowedTab("shipping") && <button type="button" className={activeTab === "shipping" ? "selected" : ""} onClick={() => setActiveTab("shipping")} role="tab" aria-selected={activeTab === "shipping"}>Charges &amp; shipping</button>}
            {allowedTab("holiday-sale") && <button type="button" className={activeTab === "holiday-sale" ? "selected" : ""} onClick={() => setActiveTab("holiday-sale")} role="tab" aria-selected={activeTab === "holiday-sale"}>Holiday sale</button>}
            {allowedTab("cards") && <button type="button" className={activeTab === "cards" ? "selected" : ""} onClick={() => setActiveTab("cards")} role="tab" aria-selected={activeTab === "cards"}>Word cards</button>}
            {allowedTab("music") && <button type="button" className={activeTab === "music" ? "selected" : ""} onClick={() => setActiveTab("music")} role="tab" aria-selected={activeTab === "music"}>Music cards</button>}
          </div>
          {activeTab === "products" && <button type="button" className="button button-dark" onClick={startNewProduct}>Add a product <span>+</span></button>}
        </div>

        {error && <p className="portal-error" role="alert">{error}</p>}
        {notice && <p className="admin-notice" role="status">{notice}</p>}

        {activeTab === "products" ? (
          <div className="admin-products-layout">
            <div className="admin-product-list">
              <div className="admin-search" role="search">
                <input type="search" value={productSearch} onChange={(event) => { setProductSearch(event.target.value); setProductPage(1); }} placeholder="Search products by name, category or tag" aria-label="Search products" />
                <select value={productCategory} onChange={(event) => { setProductCategory(event.target.value); setProductPage(1); }} aria-label="Category">
                  <option value="">All categories</option>
                  {productCategories.map((category) => <option value={category} key={category}>{category}</option>)}
                </select>
                <select value={productStock} onChange={(event) => { setProductStock(event.target.value as typeof productStock); setProductPage(1); }} aria-label="Stock">
                  <option value="all">Any stock</option>
                  <option value="low">Low stock (1–3)</option>
                  <option value="out">Sold out</option>
                </select>
                {(productSearch || productCategory || productStock !== "all") && (
                  <>
                    <small>{sortedProducts.length} of {products.length}</small>
                    <button type="button" className="text-button" onClick={() => { setProductSearch(""); setProductCategory(""); setProductStock("all"); setProductPage(1); }}>Clear</button>
                  </>
                )}
              </div>
              {products.length > 0 && sortedProducts.length === 0 && <p className="word-card-empty">No products match. Try another word or filter.</p>}
              {visibleProducts.map((product) => (
                <article className="admin-product-row" key={product.id}>
                  <ProductMedia src={product.image} alt="" />
                  <div className="admin-product-info">
                    <span>{product.category}</span>
                    <h3>{product.name}</h3>
                    <p>{product.description}</p>
                    <small className={getProductStock(product) <= 0 ? "admin-stock-count sold-out" : "admin-stock-count"}>
                      {getProductStock(product) <= 0 ? "Sold out" : `${formatQuantity(getProductStock(product), product.saleUnit)} in stock`}
                      {soldByKg(product) && <> · {formatPrice(product.price)} per kg · sold in steps of {formatQuantity(quantityStep(product), "kg")}</>}
                    </small>
                    <small className="gift-fit-line">{product.fit ? `Good for: ${describeGiftFit(product.fit)}` : "Good for: not set yet"}</small>
                  </div>
                  <b>{formatPrice(product.price)}</b>
                  <div className="admin-row-actions">
                    <button type="button" onClick={() => editProduct(product)}>Edit</button>
                    <button type="button" onClick={() => deleteProduct(product)}>Remove</button>
                  </div>
                </article>
              ))}
              {products.length === 0 && <div className="orders-empty"><h3>Your catalog is ready for its first product.</h3><button className="button button-dark" onClick={startNewProduct}>Add a product <span>+</span></button></div>}
              {productPageCount > 1 && (
                <nav className="admin-pagination" aria-label="Product list pages">
                  <span className="admin-pagination-summary">
                    Showing {firstVisibleProduct}–{lastVisibleProduct} of {sortedProducts.length} products
                  </span>
                  <button
                    type="button"
                    className="admin-page-arrow"
                    onClick={() => setProductPage((page) => Math.max(1, page - 1))}
                    disabled={productPage === 1}
                  >
                    Previous
                  </button>
                  <div className="admin-page-numbers">
                    {visiblePageNumbers.map((page) => (
                      <button
                        type="button"
                        key={page}
                        className={page === productPage ? "selected" : ""}
                        aria-current={page === productPage ? "page" : undefined}
                        aria-label={`Page ${page}`}
                        onClick={() => setProductPage(page)}
                      >
                        {page}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="admin-page-arrow"
                    onClick={() => setProductPage((page) => Math.min(productPageCount, page + 1))}
                    disabled={productPage === productPageCount}
                  >
                    Next
                  </button>
                </nav>
              )}
            </div>
            <form className="product-editor" id="product-editor" onSubmit={saveProduct} noValidate>
              <p className="eyebrow">{editingId ? "Edit the details" : "Add something lovely"}</p>
              <h2>{editingId ? "Update product" : "New product"}</h2>
              <label className="field-label">Product name
                <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={limits.productName.max} {...productForm.field("name", "product")} />
                <FieldError idPrefix="product" name="name" message={productForm.errors.name} />
              </label>
              <div className="form-pair">
                <label className="field-label">Category
                  <input value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} list="product-categories" maxLength={limits.productCategory.max} {...productForm.field("category", "product")} />
                  <FieldError idPrefix="product" name="category" message={productForm.errors.category} />
                  <datalist id="product-categories">{Array.from(new Set(products.map((product) => product.category))).map((category) => <option value={category} key={category} />)}</datalist>
                </label>
                <label className="field-label">{draft.saleUnit === "kg" ? "Price per kg (ETB, birr)" : "Price (ETB, birr)"}
                  <input type="number" inputMode="decimal" min="0.01" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} {...productForm.field("price", "product")} />
                  <FieldError idPrefix="product" name="price" message={productForm.errors.price} />
                </label>
              </div>
              <fieldset className="sold-by-field">
                <legend>Sold by</legend>
                <div className="sold-by-options">
                  <label><input type="radio" name="sale-unit" checked={draft.saleUnit === "piece"} onChange={() => setDraft({ ...draft, saleUnit: "piece", unitStep: "1" })} /> The piece</label>
                  <label><input type="radio" name="sale-unit" checked={draft.saleUnit === "kg"} onChange={() => setDraft({ ...draft, saleUnit: "kg" })} /> The kilogram <small>(tef, shiro, berbere…)</small></label>
                </div>
                {draft.saleUnit === "kg" && (
                  <label className="field-label">Customers buy in steps of
                    <select value={draft.unitStep} onChange={(event) => setDraft({ ...draft, unitStep: event.target.value })}>
                      <option value="0.25">250 g (0.25 kg)</option>
                      <option value="0.5">500 g (0.5 kg)</option>
                      <option value="1">1 kg</option>
                    </select>
                    <FieldHint>The price above is per kg. A customer buying 2.5 kg pays 2.5 × that price.</FieldHint>
                  </label>
                )}
              </fieldset>
              <label className="field-label">{draft.saleUnit === "kg" ? "Kilograms in stock" : "Quantity in stock"}
                <input type="number" inputMode={draft.saleUnit === "kg" ? "decimal" : "numeric"} min="0" step={draft.saleUnit === "kg" ? "0.001" : "1"} value={draft.stockQuantity} onChange={(event) => setDraft({ ...draft, stockQuantity: event.target.value })} {...productForm.field("stockQuantity", "product")} />
                <FieldError idPrefix="product" name="stockQuantity" message={productForm.errors.stockQuantity} />
              </label>
              <label className="field-label">Description
                <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} rows={3} maxLength={limits.productDescription.max} {...productForm.field("description", "product")} />
                <CharacterCount value={draft.description} max={limits.productDescription.max} />
                <FieldError idPrefix="product" name="description" message={productForm.errors.description} />
              </label>
              <ProductPictures
                main={draft.image}
                views={draft.views}
                busy={uploadingImages || savingProduct}
                turnGif={turnGif}
                onChange={({ main, views }) => setDraft((current) => ({ ...current, image: main, views }))}
                onFiles={(files, slot) => void addImageFiles(files, slot === "main" ? { type: "main" } : { type: "view" })}
              />
              <FieldError idPrefix="product" name="image" message={productForm.errors.image || productForm.errors.gallery} />
              <div className="admin-color-options">
                <div className="admin-color-options-heading">
                  <div><b>Color options</b><span>Choose a swatch and add photos for each color.</span></div>
                  <button type="button" className="text-button" disabled={uploadingImages} onClick={() => setDraft({
                    ...draft,
                    colors: [...draft.colors, { name: "", hex: "#59724f" }],
                  })}>+ Add color</button>
                </div>
                {draft.colors.map((option, index) => (
                  <section className="admin-color-option" key={index}>
                    <div className="admin-color-option-fields">
                      <label className="field-label">Color name
                        <input value={option.name} maxLength={35} disabled={uploadingImages} onChange={(event) => updateColor(index, { name: event.target.value })} placeholder="Forest green" />
                      </label>
                      <label className="field-label">Color swatch
                        <input type="color" value={option.hex} disabled={uploadingImages} onChange={(event) => updateColor(index, { hex: event.target.value })} />
                      </label>
                      <button type="button" className="text-button remove-color-option" disabled={uploadingImages} onClick={() => setDraft({
                        ...draft,
                        colors: draft.colors.filter((_, colorIndex) => colorIndex !== index),
                      })}>Remove</button>
                    </div>
                    <label className="field-label">{option.name || `Color ${index + 1}`} gallery URLs <span>ONE PER LINE</span>
                      <textarea
                        value={(option.images || []).filter((image) => !isUploadedMedia(image)).join("\n")}
                        onChange={(event) => {
                          const urls = event.target.value.split(/\r?\n/).map((image) => image.trim()).filter(Boolean);
                          const uploads = (option.images || []).filter(isUploadedMedia);
                          updateColor(index, { images: [...urls, ...uploads] });
                        }}
                        rows={2}
                        placeholder="https://example.com/forest-color.jpg"
                      />
                    </label>
                    <label className="field-label">Upload {option.name || "color"} photos, GIFs or short videos
                      <input
                        type="file"
                        accept={pictureFileTypes}
                        multiple
                        disabled={uploadingImages || !option.name.trim()}
                        onChange={(event) => handleImageUpload(event, index)}
                      />
                    </label>
                    {(option.images || []).some(isUploadedMedia) && (
                      <div className="admin-image-previews">
                        {(option.images || []).map((image, imageIndex) =>
                          isUploadedMedia(image) ? (
                            <div className="admin-image-preview" key={`${imageIndex}-${image.length}`}>
                              <ProductMedia src={image} alt={`${option.name} variant ${isVideoSource(image) ? "video" : "photo"}`} video="loop" />
                              <button type="button" disabled={uploadingImages} onClick={() => removeColorImage(index, imageIndex)}>Remove</button>
                            </div>
                          ) : null,
                        )}
                      </div>
                    )}
                  </section>
                ))}
                <FieldError idPrefix="product" name="colors" message={productForm.errors.colors} />
              </div>
              <label className="field-label">Size choices <span>COMMA-SEPARATED</span>
                <input value={draft.sizes} onChange={(event) => setDraft({ ...draft, sizes: event.target.value })} placeholder="Small, Medium, Large" {...productForm.field("sizes", "product")} />
                <FieldError idPrefix="product" name="sizes" message={productForm.errors.sizes} />
              </label>
              <div className="form-pair">
                <label className="field-label">Image background
                  <input type="color" value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} />
                </label>
                <label className="field-label">Product label <span>OPTIONAL</span>
                  <input value={draft.tag} onChange={(event) => setDraft({ ...draft, tag: event.target.value })} placeholder="Bestseller" maxLength={limits.productTag.max} {...productForm.field("tag", "product")} />
                  <FieldError idPrefix="product" name="tag" message={productForm.errors.tag} />
                </label>
              </div>
              <GiftFitFields fit={draft.fit} onChange={(fit) => setDraft((current) => ({ ...current, fit }))} />
              {error && <p className="form-error" role="alert">{error}</p>}
              <SubmitButton busy={uploadingImages || savingProduct} busyLabel={uploadingImages ? "Uploading…" : "Saving…"} arrow="↗">{editingId ? "Save changes" : "Add to catalog"}</SubmitButton>
              {editingId && <button type="button" className="text-button cancel-edit" disabled={uploadingImages} onClick={() => { setEditingId(""); setDraft(emptyDraft); productForm.reset(); setError(""); }}>Cancel editing</button>}
            </form>
          </div>
        ) : activeTab === "cards" ? (
          <WordCardsAdmin />
        ) : activeTab === "packages" ? (
          <PackagesAdmin products={products} />
        ) : activeTab === "music" ? (
          <MusicCardsAdmin />
        ) : activeTab === "sales" ? (
          <>
            <AdminSales />
            <OwnerSales />
          </>
        ) : activeTab === "shipping" ? (
          <ChargesAdmin />
        ) : activeTab === "holiday-sale" ? (
          <HolidaySaleAdmin />
        ) : activeTab === "users" ? (
          <section className="admin-users" aria-label="User accounts">
            <div className="admin-users-heading">
              <div><p className="eyebrow">Account directory</p><h2>Users and access</h2><p>Review account details and manage each person’s name and roles.</p></div>
              <span>{usersTotal} {userQuery || userRole ? "found" : "total"} {usersTotal === 1 ? "account" : "accounts"}</span>
            </div>
            <div className="admin-search" role="search">
              <input type="search" value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Search users by name, email or phone" aria-label="Search users" />
              <select value={userRole} onChange={(event) => { setUserPage(1); setUserRole(event.target.value as typeof userRole); }} aria-label="Role">
                <option value="">Any role</option>
                <option value="customer">Customers</option>
                <option value="delivery">Delivery people</option>
                <option value="service_owner">Service owners</option>
                <option value="shop_owner">Shop owners</option>
                <option value="admin">Admins</option>
              </select>
              {(userSearch || userRole) && <button type="button" className="text-button" onClick={() => { setUserSearch(""); setUserQuery(""); setUserRole(""); setUserPage(1); }}>Clear</button>}
            </div>
            {usersLoading ? (
              <p className="admin-users-loading">Loading user accounts…</p>
            ) : users.length === 0 ? (
              <div className="orders-empty"><h3>{userQuery || userRole ? "No users match this search." : "No user accounts found."}</h3></div>
            ) : (
              <div className="admin-users-list">
                {users.map((user) => {
                  const userDraft = userDrafts[user.id] || { name: user.name, roles: user.roles };
                  const rolesChanged = userDraft.roles.length !== user.roles.length ||
                    userDraft.roles.some((role) => !user.roles.includes(role));
                  const draftAreas = userDraft.adminAreas !== undefined ? userDraft.adminAreas : user.adminAreas;
                  const areasChanged = userDraft.roles.includes("admin") && JSON.stringify(draftAreas) !== JSON.stringify(user.roles.includes("admin") ? user.adminAreas : null);
                  const hasChanges = userDraft.name.trim() !== user.name || rolesChanged || areasChanged;
                  // Only a full admin changes an admin's account.
                  const locked = user.roles.includes("admin") && !isFullAdmin(session.user);
                  const setAreas = (areas: AdminArea[] | null) => setUserDrafts((current) => ({ ...current, [user.id]: { ...(current[user.id] || userDraft), adminAreas: areas } }));
                  return (
                    <article className="admin-user-card" key={user.id}>
                      <div className="admin-user-details">
                        <div className="admin-user-title">
                          <div><h3>{user.name}</h3><span>{user.roles.length ? user.roles.join(" · ") : "No access role"}{user.roles.includes("admin") && (user.adminAreas ? ` (limited: ${adminAreas.filter((area) => user.adminAreas?.includes(area.id)).map((area) => area.label).join(", ")})` : " (full)")}</span></div>
                          <div className="admin-user-badges">
                            <span className={`admin-user-status status-${user.status}`}>{user.status}</span>
                            {user.mustChangePassword && <span className="admin-user-password-warning">Password change required</span>}
                          </div>
                        </div>
                        <p>{user.email || "No email address"} <span>·</span> {user.phone || "No phone number"}</p>
                        <small>
                          {user.phone ? user.phoneVerified ? "Phone verified" : "Phone not verified" : "No phone to verify"}
                          {user.deliveryActive !== null && ` · Delivery ${user.deliveryActive ? "active" : "inactive"}`}
                        </small>
                        {temporaryPassword?.userId === user.id && (
                          <div className="admin-temporary-password" role="status">
                            <b>One-time temporary password</b>
                            <code>{temporaryPassword.value}</code>
                            <span>Copy it now and share it privately. It will not be shown again after leaving this page.</span>
                          </div>
                        )}
                        {locked && <p className="admin-user-locked">Only a full admin can change an admin&apos;s account.</p>}
                        {user.status !== "deleted" && !locked && (
                          <div className="admin-user-actions">
                            <button type="button" disabled={userActionId === user.id} onClick={() => void performUserAction(user, "reset-password")}>
                              Reset password
                            </button>
                            {user.status === "active" ? (
                              <button type="button" disabled={userActionId === user.id} onClick={() => void performUserAction(user, "suspend")}>
                                Suspend account
                              </button>
                            ) : (
                              <button type="button" disabled={userActionId === user.id} onClick={() => void performUserAction(user, "restore")}>
                                Restore account
                              </button>
                            )}
                            <button
                              type="button"
                              className="danger"
                              disabled={userActionId === user.id}
                              onClick={() => void performUserAction(user, "delete")}
                            >
                              Delete account
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="admin-user-editor">
                        <label className="field-label">Display name
                          <input
                            value={userDraft.name}
                            maxLength={70}
                            disabled={user.status === "deleted" || locked}
                            onChange={(event) => setUserDrafts((current) => ({
                              ...current,
                              [user.id]: { ...userDraft, name: event.target.value },
                            }))}
                          />
                        </label>
                        <fieldset className="admin-user-roles">
                          <legend>Account access</legend>
                          {([
                            "customer",
                            // Only a full admin gives admin access.
                            ...(isFullAdmin(session.user) || user.roles.includes("admin") ? ["admin" as const] : []),
                            "delivery",
                            // Given with the business details in the Services tab; here it can only be taken away.
                            ...(user.roles.includes("service_owner") ? ["service_owner" as const] : []),
                            ...(user.roles.includes("shop_owner") ? ["shop_owner" as const] : []),
                          ] as const).map((role) => (
                            <label key={role}>
                              <input
                                type="checkbox"
                                checked={userDraft.roles.includes(role)}
                                disabled={user.status === "deleted" || locked}
                                onChange={(event) => setUserDrafts((current) => {
                                  const currentDraft = current[user.id] || userDraft;
                                  const nextRoles = event.target.checked
                                    ? [...currentDraft.roles, role]
                                    : currentDraft.roles.filter((item) => item !== role);
                                  return { ...current, [user.id]: { ...currentDraft, roles: nextRoles } };
                                })}
                              />
                              {role === "admin" ? "Administrator" : role === "delivery" ? "Delivery" : role === "service_owner" ? "Service owner" : role === "shop_owner" ? "Shop owner" : "Customer"}
                            </label>
                          ))}
                        </fieldset>
                        {userDraft.roles.includes("admin") && isFullAdmin(session.user) && (
                          <fieldset className="admin-user-areas">
                            <legend>Admin access</legend>
                            <label><input type="radio" name={`areas-${user.id}`} checked={draftAreas === null} disabled={user.status === "deleted"} onChange={() => setAreas(null)} />
                              <span><b>Full admin</b><small>Everything, including giving others admin access</small></span></label>
                            <label><input type="radio" name={`areas-${user.id}`} checked={draftAreas !== null} disabled={user.status === "deleted" || user.id === session.user.id} onChange={() => setAreas(draftAreas || ["orders"])} />
                              <span><b>Only these parts</b><small>{user.id === session.user.id ? "Another full admin can limit you" : "They see only the parts you tick"}</small></span></label>
                            {draftAreas !== null && (
                              <div className="admin-area-list">
                                {adminAreas.map((area) => (
                                  <label key={area.id}>
                                    <input type="checkbox" checked={draftAreas.includes(area.id)} disabled={user.status === "deleted"}
                                      onChange={(event) => {
                                        const next = event.target.checked ? [...draftAreas, area.id] : draftAreas.filter((item) => item !== area.id);
                                        if (next.length) setAreas(adminAreas.map((item) => item.id).filter((id) => next.includes(id)));
                                      }} />
                                    <span><b>{area.label}</b><small>{area.hint}</small></span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </fieldset>
                        )}
                        {userErrors[user.id] && <span className="field-error" role="alert">{userErrors[user.id]}</span>}
                        <button
                          type="button"
                          className="button button-dark"
                          disabled={!hasChanges || user.status === "deleted" || savingUserId === user.id || locked}
                          onClick={() => void saveUser(user)}
                        >
                          {savingUserId === user.id ? "Saving…" : "Save user changes"} <span>→</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <nav className="admin-pagination" aria-label="User list pages">
              <span className="admin-pagination-summary">
                Showing {usersTotal ? (userPage - 1) * usersPerPage + 1 : 0}–{Math.min(userPage * usersPerPage, usersTotal)} of {usersTotal} users
              </span>
              {userPageCount > 1 && <>
                <button
                  type="button"
                  className="admin-page-arrow"
                  onClick={() => setUserPage((page) => Math.max(1, page - 1))}
                  disabled={userPage === 1 || usersLoading}
                >Previous</button>
                <div className="admin-page-numbers">
                  {visibleUserPageNumbers.map((page) => (
                    <button
                      type="button"
                      key={page}
                      className={page === userPage ? "selected" : ""}
                      aria-current={page === userPage ? "page" : undefined}
                      aria-label={`Page ${page}`}
                      disabled={usersLoading}
                      onClick={() => setUserPage(page)}
                    >{page}</button>
                  ))}
                </div>
                <button
                  type="button"
                  className="admin-page-arrow"
                  onClick={() => setUserPage((page) => Math.min(userPageCount, page + 1))}
                  disabled={userPage === userPageCount || usersLoading}
                >Next</button>
              </>}
            </nav>
          </section>
        ) : activeTab === "services" ? (
          <ServicesAdmin onChange={loadAttention} />
        ) : activeTab === "shop-owners" ? (
          <ShopOwnersAdmin onChange={loadAttention} />
        ) : activeTab === "withdrawals" ? (
          <Withdrawals kinds={withdrawalKinds(session?.user)} onCount={loadAttention} />
        ) : activeTab === "reports" ? (
          <ReportsAdmin onCount={loadAttention} />
        ) : activeTab === "delivery" ? (
          <div className="admin-delivery-people">
            <form className="delivery-account-form" onSubmit={(event) => void createDeliveryPerson(event)} noValidate>
              <p className="eyebrow">Add your delivery team</p>
              <h2>Create a delivery account</h2>
              <div className="form-pair">
                <label className="field-label">Full name
                  <input value={deliveryAccount.name} onChange={(event) => setDeliveryAccount({ ...deliveryAccount, name: event.target.value })} maxLength={limits.personName.max} autoComplete="off" {...deliveryAccountForm.field("name", "driver")} />
                  <FieldError idPrefix="driver" name="name" message={deliveryAccountForm.errors.name} />
                </label>
                <label className="field-label">Email
                  <input type="email" value={deliveryAccount.email} onChange={(event) => setDeliveryAccount({ ...deliveryAccount, email: event.target.value })} autoComplete="off" {...deliveryAccountForm.field("email", "driver")} />
                  <FieldError idPrefix="driver" name="email" message={deliveryAccountForm.errors.email} />
                </label>
              </div>
              <div className="form-pair">
                <label className="field-label">Phone number
                  <input type="tel" inputMode="tel" value={deliveryAccount.phone} onChange={(event) => setDeliveryAccount({ ...deliveryAccount, phone: event.target.value })} placeholder="0912 345 678" autoComplete="off" {...deliveryAccountForm.field("phone", "driver")} />
                  <FieldError idPrefix="driver" name="phone" message={deliveryAccountForm.errors.phone} />
                </label>
                <label className="field-label">Temporary password
                  <PasswordInput value={deliveryAccount.password} onChange={(event) => setDeliveryAccount({ ...deliveryAccount, password: event.target.value })} autoComplete="new-password" {...deliveryAccountForm.field("password", "driver")} />
                  <PasswordStrengthMeter value={deliveryAccount.password} />
                  <FieldError idPrefix="driver" name="password" message={deliveryAccountForm.errors.password} />
                </label>
              </div>
              <p className="demo-warning">Use at least 12 characters. The account is active immediately and requires a password change at first sign-in. Share credentials only through a private channel.</p>
              <SubmitButton busy={creatingDeliveryAccount} busyLabel="Creating…">Create delivery account</SubmitButton>
            </form>
            {deliveryPeople.length === 0 ? (
              <div className="orders-empty"><h3>No delivery applications yet.</h3><p>Verified customers can apply from the delivery portal.</p><a className="button button-outline" href="/delivery">Open delivery portal <span>↗</span></a></div>
            ) : <>
              <div className="admin-search" role="search">
                <input type="search" value={driverSearch} onChange={(event) => setDriverSearch(event.target.value)} placeholder="Search delivery people by name or phone" aria-label="Search delivery people" />
                {driverSearch && <button type="button" className="text-button" onClick={() => setDriverSearch("")}>Clear</button>}
              </div>
              {deliveryPeople.filter((person) => {
                const words = driverSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
                const digits = driverSearch.replace(/\D/g, "").replace(/^0/, "");
                const text = `${person.name} ${person.phone} ${person.active ? "approved active" : "awaiting approval"}`.toLowerCase();
                return words.every((word) => text.includes(word)) || (digits.length >= 3 && person.phone.replace(/\D/g, "").includes(digits));
              }).map((person) => (
              <article className="admin-driver-row" key={person.id}>
                <div><p>{person.active ? "APPROVED" : "AWAITING APPROVAL"}</p><h3>{person.name}</h3><span>{person.phone}</span></div>
                <button type="button" className={`button ${person.active ? "button-outline" : "button-dark"}`} onClick={() => void setDeliveryApproval(person, !person.active)}>
                  {person.active ? "Deactivate" : "Approve"}
                </button>
              </article>
            ))}
            </>}
          </div>
        ) : (
          <>
          {notifications.length > 0 && (
            <section className="account-notifications" aria-label="Delivery notifications">
              <div className="notifications-heading">
                <p className="eyebrow">Notifications · {notifications.filter((item) => !item.readAt).length} unread</p>
              </div>
              {notifications.slice(0, 8).map((notification) => (
                <article className={`account-notification clickable${notification.readAt ? " read" : ""} event-${notification.eventType || "update"}`} key={notification.id}
                  role="link" tabIndex={0} onClick={() => openAdminNotification(notification)}
                  onKeyDown={(event) => { if (event.key === "Enter") openAdminNotification(notification); }}>
                  <span className="notification-icon" aria-hidden="true">{adminIcons[notification.eventType || ""] || "•"}</span>
                  <p>{notification.message}</p><span>{new Date(notification.createdAt).toLocaleString()}</span>
                  {!notification.readAt && <button type="button" onClick={(event) => { event.stopPropagation(); void markAdminNotificationRead(notification); }}>Mark read</button>}
                </article>
              ))}
            </section>
          )}
          <div className="order-filter" role="group" aria-label="Filter orders">
            {([["open", "Open"], ["delivered", "Delivered"], ["all", "All"]] as const).map(([value, label]) => (
              <button type="button" key={value} className={orderFilter === value ? "selected" : ""} aria-pressed={orderFilter === value} onClick={() => setOrderFilter(value)}>
                {label} <span>{value === "all" ? orders.length : orders.filter((order) => (order.status === "Delivered") === (value === "delivered")).length}</span>
              </button>
            ))}
          </div>
          <div className="admin-search" role="search">
            <input type="search" value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder="Search orders: number, customer, recipient, phone, city or product" aria-label="Search orders" />
            <select value={orderPayment} onChange={(event) => setOrderPayment(event.target.value as typeof orderPayment)} aria-label="Payment">
              <option value="all">Any payment</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Pay on delivery</option>
              <option value="pending">Waiting for payment</option>
              <option value="cancelled">Cancelled</option>
            </select>
            {(orderSearch || orderPayment !== "all") && (
              <>
                <small>{shownOrders.length} found</small>
                <button type="button" className="text-button" onClick={() => { setOrderSearch(""); setOrderPayment("all"); }}>Clear</button>
              </>
            )}
          </div>
          <div className="admin-orders">
            {orders.length > 0 && shownOrders.length === 0 && <p className="word-card-empty">No orders match. Try another word, or choose &ldquo;All&rdquo; above.</p>}
            {orders.length === 0 ? (
              <div className="orders-empty"><span>♡</span><h3>No orders yet.</h3><p>Customer orders will appear here with delivery controls and a tracking QR.</p><a className="button button-dark" href="/">Go to the shop <span>↗</span></a></div>
            ) : shownOrders.map((order) => {
              const changes = getOrderDraft(order);
              const total = Math.round((order.items.reduce((sum, item) => sum + lineTotal(item.price, item.quantity), 0) + (order.shippingFee ?? 0) + (order.serviceCharge ?? 0)) * 100) / 100;
              return (
                <article className="admin-order-card" key={order.id} id={`admin-order-${order.id}`}>
                  <div className="admin-order-main">
                    <div className="admin-order-heading">
                      <div><p className="eyebrow">Order received</p><h2>{order.orderNumber}</h2><span>{new Date(order.placedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span></div>
                      <span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span>
                    </div>
                    {order.paymentStatus && (
                      <p className={`admin-payment payment-${order.paymentStatus}`}>
                        {order.paymentStatus === "paid"
                          ? <>✓ Paid {formatMoney(order.amountDue ?? 0, order.currency || "ETB")} with Chapa{order.currency === "USD" && order.exchangeRate ? ` · NBE rate ${order.exchangeRate} ETB/USD` : ""}{order.paidAt ? ` · ${new Date(order.paidAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : ""}</>
                          : order.paymentStatus === "pending" ? "Waiting for Chapa payment. Don't send yet."
                          : order.paymentStatus === "cancelled" ? "Payment never completed. Order cancelled and stock returned."
                          : "Not paid online (cash on delivery)."}
                      </p>
                    )}
                    <div className="admin-customer"><b>{order.customer.name}</b><span>{order.customer.email || order.customer.phone}</span></div>
                    {order.service && (
                      <div className="order-service">
                        <p className="eyebrow">🎀 Service booking · {order.service.status === "done" ? "finished" : "booked"}</p>
                        <b>{order.service.name}</b>
                        <span>📅 {bookingTime(order.service.startsAt)}</span>
                        {order.service.includes.length > 0 && <span>{order.service.includes.join(" + ")}</span>}
                        <span>For {order.delivery?.recipientName} · {order.delivery?.phone}{order.service.forSelf ? " (the customer)" : ""}</span>
                        <span>Service code <b>{order.service.code}</b> · {order.service.recipientTextedAt ? "recipient texted" : "recipient not texted"}</span>
                      </div>
                    )}
                    {order.delivery && (
                      <div className="admin-delivery-details">
                        <p className="eyebrow">{order.service ? order.items.some((item) => !item.isService) ? "Bring the products to" : "The service is at (nothing to deliver)" : "Deliver to"}</p>
                        <b>{order.service?.businessName ?? order.delivery.recipientName}</b>
                        <span>{order.service?.businessPhone || order.delivery.phone}</span>
                        <address>
                          {order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}<br />
                          {order.delivery.city}, {order.delivery.region}{order.delivery.postalCode ? ` ${order.delivery.postalCode}` : ""}<br />
                          {order.delivery.country}
                        </address>
                        {deliveryMapLink(order.delivery) && (
                          <a className="map-link" href={deliveryMapLink(order.delivery)!} target="_blank" rel="noreferrer">📍 Pinned location on map</a>
                        )}
                        {order.delivery.locationConfirmedAt && <span className="route-confirmed-badge">✓ Location confirmed by recipient</span>}
                      </div>
                    )}
                    {order.paymentStatus !== "cancelled" && (
                      <div className="admin-tracking">
                        <button
                          type="button"
                          className="location-button"
                          aria-expanded={Boolean(trackingOpen[order.id])}
                          onClick={() => setTrackingOpen((current) => ({ ...current, [order.id]: !current[order.id] }))}
                        >
                          {trackingOpen[order.id] ? "Hide tracking" : order.status === "Shipped" && order.deliveryAcceptedAt ? "🛰 Track live" : "🛰 Tracking timeline"}
                        </button>
                        {trackingOpen[order.id] && <OrderTracking orderId={order.id} />}
                      </div>
                    )}
                    <div className="admin-order-lines">
                      {order.items.map((item, index) => <div key={`${order.id}-${item.id}-${index}`}><span>{item.contents ? "🧺 " : ""}{item.name} × {formatQuantity(item.quantity, item.unit)}{item.contents && <small className="order-option order-package-contents">{item.contents.map((content) => `${formatQuantity(content.quantity, content.unit)} ${content.name}`).join(" · ")}</small>}{item.options && Object.entries(item.options).map(([name, value]) => <small className="order-option" key={name}>{name}: {value}</small>)}</span><b>{formatPrice(lineTotal(item.price, item.quantity))}</b></div>)}
                      {order.sale && <div><span>{order.sale.name} sale</span><b>{order.sale.percent}% off, included</b></div>}
                      {order.serviceCharge !== undefined && <div><span>Mesbo service charge</span><b>{formatPrice(order.serviceCharge)}</b></div>}
                      {order.shippingFee !== undefined && <div><span>Shipping{order.shippingKm !== undefined ? ` · ${order.shippingKm} km` : ""}</span><b>{formatPrice(order.shippingFee)}</b></div>}
                      <div className="admin-order-total"><span>Total</span><b>{formatPrice(total)}</b></div>
                    </div>
                    {order.status === "Delivered" ? (
                      <p className="delivery-complete-note">{order.service ? "The service is finished. Order updates are locked." : "Recipient confirmed delivery. Order updates are locked."}</p>
                    ) : order.service && !order.items.some((item) => !item.isService) ? (
                      <p className="delivery-complete-note">Only the service, no products: nothing to deliver. The order is finished when {order.service.businessName} types the service code.</p>
                    ) : <div className="delivery-editor">
                      <label className="field-label">Delivery status
                        <select value={changes.status} aria-invalid={orderErrors[order.id]?.status ? true : undefined} onChange={(event) => setOrderDrafts({ ...orderDrafts, [order.id]: { ...changes, status: event.target.value as OrderDraft["status"] } })}>
                          {statuses.map((status) => <option value={status} key={status}>{status}</option>)}
                        </select>
                      </label>
                      <label className="field-label">Delivery person
                        <select value={changes.driverId} aria-invalid={orderErrors[order.id]?.driverId ? true : undefined} onChange={(event) => setOrderDrafts({ ...orderDrafts, [order.id]: { ...changes, driverId: event.target.value } })}>
                          <option value="">Unassigned</option>
                          {deliveryPeople.filter((person) => person.active || person.id === changes.driverId).map((person) => <option value={person.id} key={person.id}>{person.name} · {person.phone}</option>)}
                        </select>
                        <FieldError idPrefix={`order-${order.id}`} name="driverId" message={orderErrors[order.id]?.driverId} />
                      </label>
                      <label className="field-label">Carrier tracking number
                        <input value={changes.trackingNumber} aria-invalid={orderErrors[order.id]?.trackingNumber ? true : undefined} onChange={(event) => setOrderDrafts({ ...orderDrafts, [order.id]: { ...changes, trackingNumber: event.target.value } })} placeholder="Optional" maxLength={limits.trackingNumber.max} />
                        <FieldError idPrefix={`order-${order.id}`} name="trackingNumber" message={orderErrors[order.id]?.trackingNumber} />
                      </label>
                      <button type="button" className="button button-dark" disabled={savingOrderId === order.id} onClick={() => void saveOrder(order)}>{savingOrderId === order.id ? "Saving…" : <>Save update <span>→</span></>}</button>
                    </div>}
                  </div>
                  <aside className={`admin-order-qr${printingOrderId === order.id ? " print-target" : ""}`}>
                    {order.giftId ? (
                      <>
                        <GiftQrCard
                          giftId={order.giftId}
                          recipientName={order.delivery?.recipientName.split(" ")[0]}
                          compact
                          onPrint={() => { setPrintingOrderId(order.id); window.setTimeout(() => window.print(), 100); }}
                        />
                        <small className={`gift-open-state${order.giftOpenedAt ? " opened" : ""}`}>{order.giftOpenedAt ? `♥ Opened ${new Date(order.giftOpenedAt).toLocaleDateString()}` : "Not opened yet"}</small>
                        {order.giftReplyCount ? <small className="gift-open-state opened">✉ Thank-you sent ({order.giftReplyCount})</small> : null}
                        {!order.service && <small className={`gift-open-state${order.giftRecipientNotifiedAt ? " opened" : ""}`}>{order.giftRecipientNotifiedAt ? `✆ Recipient texted ${new Date(order.giftRecipientNotifiedAt).toLocaleDateString()}` : "Recipient not texted yet (sent when the driver accepts)"}</small>}
                        <small className={`gift-open-state${order.deliveryAcceptedAt ? " opened" : ""}`}>{order.deliveryAcceptedAt ? `🚚 Driver accepted ${new Date(order.deliveryAcceptedAt).toLocaleDateString()}` : order.deliveryPersonId ? "Waiting for the driver to accept" : "No driver assigned yet"}</small>
                        <span className="admin-qr-note">{order.service
                          ? "Print and attach to the flower. They get it at the service, and the message opens once the owner finishes the booking."
                          : "Print and attach to the parcel. When the recipient scans it after delivery, we text them a code to open the message."}</span>
                      </>
                    ) : (
                      <>
                        <QRCodeSVG value={`${siteOrigin}/account?order=${order.id}`} size={132} level="M" marginSize={4} />
                        <b>ORDER TRACKING</b>
                        <span>Scan to view this order in the customer&apos;s account.</span>
                        <button type="button" className="text-button print-order-qr" onClick={() => { setPrintingOrderId(order.id); window.setTimeout(() => window.print(), 100); }}>Print QR</button>
                      </>
                    )}
                  </aside>
                </article>
              );
            })}
          </div>
          </>
        )}
      </section>
      <footer className="portal-footer"><a href="/">← Back to the shop</a><a href="/delivery">Delivery person portal</a></footer>
    </main>
  );
}
