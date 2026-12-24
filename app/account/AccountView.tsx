"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import SiteHeader from "../components/SiteHeader";
import GiftQrCard from "../components/GiftQrCard";
import OrderTracking from "../components/OrderTracking";
import ProductMedia from "../components/ProductMedia";
import OrderDetails from "../components/OrderDetails";
import RideSummary from "../components/RideSummary";
import { rideClassNames } from "../lib/rides";
import SaleCard from "../components/SaleCard";
import GiftMessages, { GiftRecording, GiftReplies } from "./GiftMessages";
import { usePreferences } from "../components/Preferences";
import { requestTelegramPhone, telegramInitData, useInTelegram } from "../lib/telegram";
import { useInNativeApp } from "../lib/nativeApp";
import { FieldError, FieldHint, PasswordInput, PasswordStrengthMeter, readApiError, SubmitButton, useFormValidation } from "../components/form";
import { afterSignIn, dashboardFor } from "../lib/afterSignIn";
import { customerStorageKey, deliveryMapLink } from "../lib/shop";
import { bookingTime } from "../lib/services";
import { Stars } from "../components/ServiceRating";
import OrderSellers from "../components/OrderSellers";
import { convertFromEtb, formatForBuyer, formatMoney } from "../lib/money";
import {
  limits,
  validateConfirmation,
  validateEmailSignup,
  validateNewPassword,
  validateOtp,
  validatePasswordChange,
  validatePersonName,
  validatePhoneSignup,
  validateSignIn,
} from "../lib/validation";
import type { CustomerAccount, ShopOrder } from "../lib/shop";
import { formatQuantity, lineTotal } from "../lib/units";
import { notificationLink, notificationPlace } from "../lib/notificationLinks";
import MesobLoader from "../components/MesobLoader";
import AboutYou from "./AboutYou";
import DatesToRemember from "./DatesToRemember";
import SavedProducts from "./SavedProducts";
import InviteFriends from "./InviteFriends";
import ExtraShippingPay from "./ExtraShippingPay";
import ReceivedGifts from "./ReceivedGifts";

const orderStatuses = ["Placed", "Processing", "Shipped", "Delivered"] as const;
const maxProfileSourceBytes = 10 * 1024 * 1024;
const maxProfileImageCharacters = 600_000;
type AccountNotification = { id: string; orderId: string | null; eventType?: string; forRole?: string | null; message: string; messageAm?: string | null; createdAt: string; readAt: string | null };

const notificationIcons: Record<string, string> = {
  order_placed: "✳",
  order_status_updated: "→",
  delivery_completed: "✓",
  gift_opened: "♥",
  gift_replied: "✉",
  holiday_sale: "🎉",
};

async function compressProfileImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file for your profile picture.");
  if (file.size > maxProfileSourceBytes) throw new Error("Profile pictures must be smaller than 10 MB before compression.");
  if (typeof createImageBitmap !== "function") throw new Error("This browser doesn't support profile picture uploads.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser couldn't prepare the profile picture.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let image = canvas.toDataURL("image/jpeg", 0.82);
    if (image.length > maxProfileImageCharacters) image = canvas.toDataURL("image/jpeg", 0.62);
    if (image.length > maxProfileImageCharacters) {
      throw new Error("This picture is too detailed to save. Choose a smaller image.");
    }
    return image;
  } finally {
    bitmap.close();
  }
}

function orderMoney(order: ShopOrder, amountEtb: number): string {
  return formatForBuyer(amountEtb, {
    currency: order.currency === "USD" ? "USD" : "ETB",
    etbPerUsd: order.exchangeRate ?? null,
    country: null,
    rateDate: order.exchangeRateDate ?? null,
    rateType: null,
  });
}

const paymentLabels: Record<string, string> = {
  paid: "Paid",
  pending: "Waiting for payment",
  cancelled: "Payment not completed",
  unpaid: "Pay on delivery",
};

export default function AccountView({ view }: { view: "home" | "profile" | "security" | "orders" | "messages" | "notifications" | "dates" | "saved" | "invite" }) {
  const { data: session, status, update } = useSession();
  const { t, lang } = usePreferences();
  const dateLocale = lang === "am" ? "am-ET" : [];
  // Google refuses sign-in inside apps like Telegram, so its button is hidden there.
  const inTelegram = useInTelegram();
  // Google refuses sign-in inside phone apps (embedded browsers); email and phone work there.
  const inNativeApp = useInNativeApp();
  // In Telegram, sign-up is only with Telegram; this opens the form for an existing password.
  const [telegramPasswordLogin, setTelegramPasswordLogin] = useState(false);
  const googleOAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true" && !inTelegram;
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [notifications, setNotifications] = useState<AccountNotification[]>([]);
  const [siteOrigin, setSiteOrigin] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authMode, setAuthMode] = useState<"phone" | "email-login" | "email-signup">("email-login");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [challengePurpose, setChallengePurpose] = useState<"signup" | "profile" | null>(null);
  const [demoCode, setDemoCode] = useState("");
  // Phone sign-up step 3: after the code is checked, the person chooses a password.
  const [codeVerified, setCodeVerified] = useState<null | { existingAccount: boolean; hasPassword: boolean }>(null);
  const [phonePassword, setPhonePassword] = useState("");
  const [phonePasswordConfirm, setPhonePasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [payingOrderId, setPayingOrderId] = useState("");
  const [selectedOrder, setSelectedOrder] = useState("");
  /** The order open in full, over the page. */
  const [detailsOrderId, setDetailsOrderId] = useState("");
  const [notice, setNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  // "Email me my notifications" (null until loaded).
  const [notificationEmails, setNotificationEmails] = useState<boolean | null>(null);
  const [notificationEmailsBusy, setNotificationEmailsBusy] = useState(false);
  // "Send my notifications on Telegram" (null when the account isn't linked to Telegram).
  const [telegramNotices, setTelegramNotices] = useState<boolean | null>(null);
  const [profileImageBusy, setProfileImageBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const signInForm = useFormValidation({ login: email, password: emailPassword }, validateSignIn);
  const emailSignupForm = useFormValidation(
    { name, email, password: emailPassword, confirmPassword },
    validateEmailSignup,
  );
  const phoneForm = useFormValidation({ name, phone }, validatePhoneSignup);
  const otpForm = useFormValidation({ code }, (values) => ({ code: validateOtp(values.code) }));
  const phonePasswordForm = useFormValidation(
    { password: phonePassword, confirmPassword: phonePasswordConfirm },
    (values) => ({
      password: validateNewPassword(values.password),
      confirmPassword: validateConfirmation(values.password, values.confirmPassword),
    }),
  );
  const profileForm = useFormValidation({ name: profileName }, (values) => ({ name: validatePersonName(values.name, "full name") }));
  const passwordForm = useFormValidation(
    // The server knows whether a current password exists; phone/Google sign-ups may not have one.
    { currentPassword, newPassword, confirmNewPassword, requireCurrent: false },
    validatePasswordChange,
  );

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);
  const customer = useMemo<CustomerAccount | null>(
    () => session?.user?.id && session.user.phoneVerified
      ? {
        id: session.user.id,
        name: session.user.name || "Mesob customer",
        ...(session.user.email ? { email: session.user.email } : {}),
        ...(session.user.phone ? { phone: session.user.phone } : {}),
        provider: session.user.authMethod,
      }
      : null,
    [session],
  );

  useEffect(() => {
    setSiteOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (view !== "home" || !session?.user?.id) return;
    if (session.user.mustChangePassword) {
      window.location.replace("/account/security");
      return;
    }
    // Customers verify their phone here first; admins and owners don't need to.
    const dashboard = dashboardFor(session.user.roles);
    if (!customer && (!dashboard || dashboard === "/delivery")) return;
    window.location.replace(afterSignIn(window.location.search, session.user.roles));
  }, [customer, session?.user?.id, session?.user?.mustChangePassword, session?.user?.roles, view]);

  useEffect(() => {
    setSelectedOrder(new URL(window.location.href).searchParams.get("order") || "");
  }, []);

  useEffect(() => {
    if (!session?.user?.id) return;
    if (session.user.name) setProfileName(session.user.name);
    setProfileImage(session.user.profileImage);
  }, [session?.user?.id, session?.user?.name, session?.user?.profileImage]);

  useEffect(() => {
    if ((view !== "orders" && view !== "messages") || !customer) {
      setOrders([]);
      return;
    }
    let active = true;
    void fetch("/api/orders")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your orders couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The orders response was invalid.");
        if (!active) return;
        setOrders(result as ShopOrder[]);
        setOrdersLoaded(true);
        // Written thank-yous count as read once they are shown.
        window.dispatchEvent(new Event("mesbo:notifications-changed"));
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Your orders couldn't be loaded.");
      });
    return () => { active = false; };
  }, [customer?.id, view]);

  // The notifications page: everything Mesob told this account, newest first.
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  useEffect(() => {
    if (view !== "notifications" || !session?.user?.id) {
      setNotifications([]);
      return;
    }
    let active = true;
    void fetch("/api/notifications", { cache: "no-store" })
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your notifications couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The notifications response was invalid.");
        if (!active) return;
        setNotifications(result as AccountNotification[]);
        setNotificationsLoaded(true);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Your notifications couldn't be loaded.");
      });
    return () => { active = false; };
  }, [session?.user?.id, view]);

  useEffect(() => {
    if (!session?.user?.id || session.user.phoneVerified) return;
    if (session.user.name) setName(session.user.name);
  }, [session]);

  useEffect(() => {
    if (status === "loading") return;
    if (!customer) {
      window.localStorage.removeItem(customerStorageKey);
      return;
    }
    try {
      window.localStorage.setItem(customerStorageKey, JSON.stringify(customer));
    } catch {
      setError("Your verified account couldn't be synchronized with this browser.");
    }
  }, [customer, status]);

  const customerOrders = useMemo(
    () =>
      orders
        .filter((order) => customer && order.customer.id === customer.id)
        .sort((a, b) => {
          if (a.id === selectedOrder) return -1;
          if (b.id === selectedOrder) return 1;
          return Date.parse(b.placedAt) - Date.parse(a.placedAt);
        }),
    [customer, orders, selectedOrder],
  );

  // Opened from a notification or the QR on a parcel (?order=…): bring that order into view once the
  // orders are in, and open it in full.
  useEffect(() => {
    if (!ordersLoaded || !selectedOrder) return;
    document.getElementById(`order-${selectedOrder}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setDetailsOrderId(selectedOrder);
  }, [ordersLoaded, selectedOrder]);

  async function payAgain(orderId: string) {
    setPayingOrderId(orderId);
    setError("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, { method: "POST" });
      const result = await response.json().catch(() => ({})) as { checkoutUrl?: string; method?: string; paid?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error || "We couldn't open the payment page.");
      if (result.method === "payo") {
        // Payo opens beside the page that waits for its approval.
        window.location.assign(`/checkout/complete?order=${encodeURIComponent(orderId)}`);
        return;
      }
      if (result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      window.location.reload();
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : "We couldn't open the payment page.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setPayingOrderId("");
    }
  }

  useEffect(() => {
    if (view !== "profile" || !session?.user?.id) return;
    let cancelled = false;
    void fetch("/api/account/notification-emails", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { notificationEmails?: boolean; telegram?: boolean | null } | null) => {
        if (!cancelled && typeof data?.notificationEmails === "boolean") setNotificationEmails(data.notificationEmails);
        if (!cancelled && data && data.telegram !== undefined) setTelegramNotices(data.telegram);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [view, session?.user?.id]);

  async function changeTelegramNotices(on: boolean) {
    setNotificationEmailsBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/notification-emails", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegram: on }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your email setting could not be saved."));
      setTelegramNotices(on);
      setNotice(on ? "Your notifications will also come on Telegram." : "Telegram notifications are off.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your email setting could not be saved.");
    } finally {
      setNotificationEmailsBusy(false);
    }
  }

  async function changeNotificationEmails(on: boolean) {
    setNotificationEmailsBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/notification-emails", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your email setting could not be saved."));
      setNotificationEmails(on);
      setNotice(on ? "Your notifications will also come by email." : "Notification emails are off.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your email setting could not be saved.");
    } finally {
      setNotificationEmailsBusy(false);
    }
  }

  async function sendPhoneCode(purpose: "signup" | "profile") {
    setAuthBusy(true);
    try {
      const response = await fetch("/api/phone/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim(), purpose }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "We couldn't send a verification code.";
        throw new Error(message);
      }
      const responseData = result as { demoCode?: string };
      setDemoCode(responseData.demoCode || "");
      setChallengePurpose(purpose);
      setCodeSent(true);
      setResendIn(60);
      setError("");
      setNotice("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "We couldn't send a verification code.");
    } finally {
      setAuthBusy(false);
    }
  }

  const telegramSignup = inTelegram && !telegramPasswordLogin && !codeSent
    && (!session?.user?.id || session.user.authMethod === "telegram");

  // Inside Telegram: one tap makes (or opens) a Mesob account from the Telegram account.
  // Sharing the phone number verifies it, so no SMS code is needed to order.
  async function signUpWithTelegram() {
    setError("");
    const initData = telegramInitData();
    if (!initData) {
      setError("Open Mesob from the Telegram bot to sign up with Telegram.");
      return;
    }
    setAuthBusy(true);
    try {
      // Someone who already has an account with a verified phone isn't asked again.
      const known = await signIn("telegram", { initData, create: "0", redirect: false });
      let refreshed = known && !known.error ? await update() : null;
      if (!refreshed?.user?.phoneVerified) {
        const contact = await requestTelegramPhone();
        if (!contact) throw new Error("Mesob needs your phone number for deliveries. Tap the button again and choose Share.");
        const result = await signIn("telegram", { initData, contact, create: "1", redirect: false });
        if (result?.error) throw new Error("Telegram sign-up didn't work. Close Mesob, open it again from the bot, and try once more.");
        refreshed = await update();
      }
      if (!refreshed?.user?.id) throw new Error("Your account sign-in could not be confirmed.");
      if (refreshed.user.phoneVerified || dashboardFor(refreshed.user.roles)) {
        window.location.assign(afterSignIn(window.location.search, refreshed.user.roles));
        return;
      }
      // Telegram's number couldn't be used (another account has it): verify one by SMS.
      setNotice("Your account is ready. Verify your phone number to place orders.");
      setTelegramPasswordLogin(true);
      setAuthMode("phone");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Telegram sign-up didn't work. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function signInWithGoogle() {
    await signIn("google", { callbackUrl: window.location.href });
  }

  async function signInWithEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!signInForm.check(event)) return;
    setAuthBusy(true);
    const result = await signIn("email-password", {
      email: email.trim(),
      password: emailPassword,
      redirect: false,
    }).finally(() => setAuthBusy(false));
    if (result?.error) {
      setError("Email/phone or password is incorrect, or sign-in is temporarily locked after several tries.");
      return;
    }
    const refreshed = await update();
    if (!refreshed?.user?.id) {
      setError("Your account sign-in could not be confirmed.");
      return;
    }
    setEmailPassword("");
    if (refreshed.user.mustChangePassword) {
      window.location.assign("/account/security");
      return;
    }
    const dashboard = dashboardFor(refreshed.user.roles);
    if (refreshed.user.phoneVerified || (dashboard && dashboard !== "/delivery")) {
      window.location.assign(afterSignIn(window.location.search, refreshed.user.roles));
      return;
    }
    setAuthMode("phone");
  }

  async function registerWithEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!emailSignupForm.check(event)) return;
    setAuthBusy(true);
    try {
      const response = await fetch("/api/account/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password: emailPassword }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = typeof payload === "object" && payload !== null && "error" in payload &&
          typeof payload.error === "string" ? payload.error : "Your account could not be created.";
        throw new Error(message);
      }
      const result = await signIn("email-password", {
        email,
        password: emailPassword,
        redirect: false,
      });
      if (result?.error) {
        setAuthMode("email-login");
        throw new Error("Account created. Sign in with your email and password to continue.");
      }
      const refreshed = await update();
      if (!refreshed?.user?.id) throw new Error("Your new account could not be signed in.");
      setEmailPassword("");
      setConfirmPassword("");
    } catch (signupError) {
      setError(signupError instanceof Error ? signupError.message : "Your account could not be created.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!passwordForm.check(event)) return;
    setPasswordBusy(true);
    try {
      const completingInitialPasswordChange = session?.user?.mustChangePassword === true;
      const response = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = typeof payload === "object" && payload !== null && "error" in payload &&
          typeof payload.error === "string" ? payload.error : "Your password could not be changed.";
        throw new Error(message);
      }
      const refreshed = await update();
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      passwordForm.reset();
      if (completingInitialPasswordChange) {
        // Leave this page: staying would show an empty "Set or change password"
        // form, which reads as being asked for a new password a second time.
        const roles = refreshed?.user?.roles ?? [];
        window.location.replace(afterSignIn("", roles));
        return;
      }
      setNotice("Your password was updated.");
    } catch (passwordError) {
      setError(passwordError instanceof Error ? passwordError.message : "Your password could not be changed.");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!profileForm.check(event)) return;
    setProfileBusy(true);
    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: profileName, profileImage }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = typeof payload === "object" && payload !== null && "error" in payload &&
          typeof payload.error === "string" ? payload.error : "Your profile could not be updated.";
        throw new Error(message);
      }
      const result = payload as { name: string; profileImage: string | null };
      setProfileName(result.name);
      setProfileImage(result.profileImage);
      await update();
      setNotice("Your profile was updated.");
    } catch (profileError) {
      setError(profileError instanceof Error ? profileError.message : "Your profile could not be updated.");
    } finally {
      setProfileBusy(false);
    }
  }

  function chooseProfileImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setProfileImageBusy(true);
    setError("");
    void compressProfileImage(file)
      .then(setProfileImage)
      .catch((imageError: unknown) => {
        setError(imageError instanceof Error ? imageError.message : "The profile picture could not be prepared.");
      })
      .finally(() => setProfileImageBusy(false));
  }

  function requestPhoneCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!phoneForm.check(event)) return;
    void sendPhoneCode(session?.user?.id ? "profile" : "signup");
  }

  async function verifyPhoneCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!otpForm.check(event)) return;
    setAuthBusy(true);
    try {
      await completePhoneVerification();
    } finally {
      setAuthBusy(false);
    }
  }

  async function completePhoneVerification() {
    if (challengePurpose === "profile") {
      try {
        const response = await fetch("/api/account/phone/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), phone: phone.trim(), code }),
        });
        const result: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "That code is invalid or expired.";
          throw new Error(message);
        }
        const refreshed = await update();
        const authenticatedUser = refreshed?.user;
        if (!authenticatedUser?.id || !authenticatedUser.phoneVerified) {
          throw new Error("Your phone verification couldn't be confirmed.");
        }
        window.localStorage.setItem(
          customerStorageKey,
          JSON.stringify({
            id: authenticatedUser.id,
            name: authenticatedUser.name || "Mesob customer",
            ...(authenticatedUser.email ? { email: authenticatedUser.email } : {}),
            ...(authenticatedUser.phone ? { phone: authenticatedUser.phone } : {}),
            provider: authenticatedUser.authMethod,
          } satisfies CustomerAccount),
        );
        setCodeSent(false);
        setCode("");
        setDemoCode("");
        setNotice("Your phone number is verified. You can now shop and place an order.");
        window.location.href = afterSignIn(window.location.search, authenticatedUser.roles);
      } catch (verifyError) {
        setError(verifyError instanceof Error ? verifyError.message : "We couldn't verify that phone number.");
      }
      return;
    }
    // New phone sign-up: check the code first, then ask for a password.
    try {
      const response = await fetch("/api/phone/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim(), code }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; existingAccount?: boolean; hasPassword?: boolean };
      if (!response.ok) throw new Error(result.error || "That code is invalid or expired. Request a new code and try again.");
      setCodeVerified({ existingAccount: Boolean(result.existingAccount), hasPassword: Boolean(result.hasPassword) });
      setError("");
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "That code is invalid or expired.");
    }
  }

  async function finishPhoneSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!phonePasswordForm.check(event)) return;
    setAuthBusy(true);
    try {
      const result = await signIn("phone-otp", {
        phone,
        code,
        name,
        password: phonePassword,
        redirect: false,
      });
      if (result?.error) {
        setCodeVerified(null);
        setError("Your code expired before the account was finished. Request a new code and try again.");
        return;
      }
      const refreshed = await update();
      const authenticatedUser = refreshed?.user;
      if (!authenticatedUser?.id || !authenticatedUser.phoneVerified) {
        setError("Your phone verification couldn't be confirmed.");
        return;
      }
      window.localStorage.setItem(
        customerStorageKey,
        JSON.stringify({
          id: authenticatedUser.id,
          name: authenticatedUser.name || "Mesob customer",
          ...(authenticatedUser.email ? { email: authenticatedUser.email } : {}),
          ...(authenticatedUser.phone ? { phone: authenticatedUser.phone } : {}),
          provider: authenticatedUser.authMethod,
        } satisfies CustomerAccount),
      );
      setPhonePassword("");
      setPhonePasswordConfirm("");
      window.location.href = afterSignIn(window.location.search, authenticatedUser.roles);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut({ redirect: false });
    window.localStorage.removeItem(customerStorageKey);
    setCodeSent(false);
    setCode("");
    setChallengePurpose(null);
  }

  async function markNotificationRead(notification: AccountNotification) {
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

  async function markAllNotificationsRead() {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (!response.ok) throw new Error("Your notifications could not be marked as read.");
      const now = new Date().toISOString();
      setNotifications((current) => current.map((item) => (item.readAt ? item : { ...item, readAt: now })));
      window.dispatchEvent(new Event("mesbo:notifications-changed"));
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "Your notifications could not be marked as read.");
    }
  }

  /** Opens what a notification is about: its order on this page, or the page it belongs to. */
  function openNotification(notification: AccountNotification) {
    if (!notification.readAt) void markNotificationRead(notification);
    const link = notificationLink(notification, notificationPlace(notification, session?.user?.roles || []));
    const target = new URL(link, window.location.href);
    if (target.pathname === window.location.pathname) {
      const orderId = target.searchParams.get("order") || "";
      window.history.replaceState(null, "", link);
      setSelectedOrder(orderId);
      return;
    }
    window.location.assign(link);
  }

  if (status === "loading") {
    return <main className="portal-shell page-loading"><MesobLoader page label={t("Loading your account…")} /></main>;
  }

  return (
    <main className="portal-shell">
      <SiteHeader active={view === "orders" || view === "messages" || view === "dates" || view === "saved" ? view : "account"} />
      {(() => {
        const open = detailsOrderId ? customerOrders.find((order) => order.id === detailsOrderId) : undefined;
        return open ? <OrderDetails order={open} money={(amount) => orderMoney(open, amount)} onClose={() => setDetailsOrderId("")} /> : null;
      })()}
      {customer && <SaleCard />}
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {view === "home" ? t("Your little corner") : view === "profile" ? t("Profile settings") : view === "security" ? t("Account security") : view === "messages" ? t("Gift messages") : view === "notifications" ? t("Notifications") : view === "dates" ? t("Dates to remember") : view === "saved" ? t("Saved for later") : view === "invite" ? t("Invite friends") : t("Order tracking")}</p>
        <h1>
          {view === "home"
            ? customer ? t("Hello, {name}.", { name: customer.name.split(" ")[0] }) : t("A little account,")
            : view === "profile" ? t("Your details.")
              : view === "security" ? t("Your account, protected.")
                : view === "messages" ? t("Words from")
                : view === "notifications" ? t("What's new,")
                : view === "dates" ? t("Days that")
                : view === "saved" ? t("Little things")
                : view === "invite" ? t("Share the love,")
                : t("Your orders.")}
          <br />
          <em>{view === "home" ? customer ? t("your orders.") : t("a lot of lovely.") : view === "messages" ? t("the ones you love.") : view === "notifications" ? t("all in one place.") : view === "dates" ? t("matter to them.") : view === "saved" ? t("you loved.") : view === "invite" ? t("get a little back.") : view === "orders" ? t("on their way.") : t("made personal.")}</em>
        </h1>
        <p>
          {view === "home"
            ? t("Sign in with your email or phone and password, or sign up with your phone or Google. Verify a phone number before checkout.")
            : view === "profile" ? t("Update your name and profile picture.")
              : view === "security" ? t("Manage your password and keep your account secure.")
                : view === "messages" ? t("Listen to what they answered, and play your own message again.")
                : view === "notifications" ? t("Every update from Mesob. Tap one to open what it's about.")
                : view === "dates" ? t("Birthdays, anniversaries and holidays, with a reminder before each one.")
                : view === "saved" ? t("The gifts you saved with ♡. Add one to your bag when the day comes.")
                : view === "invite" ? t("Invite friends to Mesob: they save on their first gift, and you get a reward.")
                : t("Follow each gift’s delivery progress.")}
        </p>
      </section>

      {/* Messages are stored in English and shown in the visitor's language. */}
      {error && <p className="portal-error" role="alert">{t(error)}</p>}
      {notice && <p className="admin-notice" role="status">{t(notice)}</p>}

      {session?.user?.id && (view === "profile" || view === "security") && (
        <section
          className="account-settings account-settings-single"
          id={view === "profile" ? "account-settings" : "account-security"}
        >
          {view === "profile" && (
            <section className="profile-settings">
            <p className="eyebrow">{t("Your profile")}</p>
            <h2>{t("Account details")}</h2>
            <form className="phone-signin-form" onSubmit={(event) => void updateProfile(event)} noValidate>
              <div className="profile-picture-editor">
                {profileImage
                  ? <img src={profileImage} alt={t("Your profile")} />
                  : <span aria-hidden="true">{profileName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("")}</span>}
                <div>
                  <label className="field-label">{t("Profile picture")}
                    <input type="file" accept="image/*" onChange={chooseProfileImage} disabled={profileImageBusy} />
                  </label>
                  <small>{t("Images are resized and saved as a private JPEG, up to 450 KB.")}</small>
                  {profileImage && <button type="button" className="text-button" onClick={() => setProfileImage(null)}>{t("Remove picture")}</button>}
                </div>
              </div>
              <label className="field-label">{t("Full name")}
                <input value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={limits.personName.max} autoComplete="name" {...profileForm.field("name", "profile")} />
                <FieldError idPrefix="profile" name="name" message={profileForm.errors.name} />
              </label>
              <label className="field-label">{t("Email")}
                <input value={session.user.email || t("Not connected")} readOnly />
              </label>
              <label className="field-label">{t("Phone number")}
                <input value={session.user.phone || t("Not verified")} readOnly />
              </label>
              <SubmitButton busy={profileBusy || profileImageBusy} busyLabel={profileImageBusy ? t("Preparing picture…") : t("Saving…")}>{t("Save profile")}</SubmitButton>
            </form>
            <AboutYou />
            {notificationEmails !== null && (
              <label className="word-card-active notification-email-toggle">
                <input
                  type="checkbox"
                  checked={notificationEmails}
                  disabled={notificationEmailsBusy}
                  onChange={(event) => void changeNotificationEmails(event.target.checked)}
                />
                <span>
                  <b>{t("Email me my notifications")}</b>{" "}
                  <small>{session.user.email
                    ? t("Each notification is also sent to {email}.", { email: session.user.email })
                    : t("Connect an email to your account to get them.")}</small>
                </span>
              </label>
            )}
            {telegramNotices !== null && (
              <label className="word-card-active notification-email-toggle">
                <input
                  type="checkbox"
                  checked={telegramNotices}
                  disabled={notificationEmailsBusy}
                  onChange={(event) => void changeTelegramNotices(event.target.checked)}
                />
                <span>
                  <b>{t("Send my notifications on Telegram")}</b>{" "}
                  <small>{t("The Mesob bot sends each one to your Telegram, with a button to open it.")}</small>
                </span>
              </label>
            )}
            </section>
          )}
          {view === "security" && (
            <section className="profile-security">
            <p className="eyebrow">{t("Account security")}</p>
            <h2>{session.user.mustChangePassword ? t("Change your temporary password") : t("Set or change password")}</h2>
            {session.user.mustChangePassword && <p className="form-error">{t("Set a new password before accessing your account features.")}</p>}
            {!session.user.email && !session.user.phoneVerified && <p className="demo-warning">{t("Verify a phone number before setting a password.")}</p>}
            <form className="phone-signin-form" onSubmit={(event) => void updatePassword(event)} noValidate>
              {!session.user.mustChangePassword && (
                <label className="field-label">{t("Current password")}
                  <PasswordInput value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" {...passwordForm.field("currentPassword", "security")} />
                  {passwordForm.errors.currentPassword
                    ? <FieldError idPrefix="security" name="currentPassword" message={passwordForm.errors.currentPassword} />
                    : <FieldHint>{t("Signed up with phone or Google and never set one? Leave this empty.")}</FieldHint>}
                </label>
              )}
              <label className="field-label">{t("New password")}
                <PasswordInput value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" maxLength={limits.accountPassword.max} {...passwordForm.field("newPassword", "security")} />
                <PasswordStrengthMeter value={newPassword} />
                {passwordForm.errors.newPassword
                  ? <FieldError idPrefix="security" name="newPassword" message={passwordForm.errors.newPassword} />
                  : <FieldHint>{t("At least {min} characters. A short sentence is easy to remember.", { min: limits.accountPassword.min })}</FieldHint>}
              </label>
              <label className="field-label">{t("Confirm new password")}
                <PasswordInput value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} autoComplete="new-password" maxLength={limits.accountPassword.max} {...passwordForm.field("confirmNewPassword", "security")} />
                <FieldError idPrefix="security" name="confirmNewPassword" message={passwordForm.errors.confirmNewPassword} />
              </label>
              <SubmitButton busy={passwordBusy} busyLabel={t("Saving…")} disabled={!session.user.email && !session.user.phoneVerified}>{t("Update password")}</SubmitButton>
            </form>
            </section>
          )}
        </section>
      )}

      {view === "home" && !customer && session?.user?.mustChangePassword ? (
        <section className="signin-card">
          <p className="eyebrow">{t("One last setup step")}</p>
          <h2>{t("Change your temporary password.")}</h2>
          <p className="demo-warning">{t("Your account will be ready as soon as you set a new password.")}</p>
          <a className="button button-dark" href="/account/security">{t("Go to account security")} <span>↗</span></a>
        </section>
      ) : view === "home" && !customer ? (
        <section className="signin-card">
          <p className="eyebrow">
            {codeVerified
              ? t("Phone verified ✓")
              : codeSent
              ? t("Phone verification")
              : session?.user?.id
              ? t("Finish setting up your account")
              : authMode === "email-login" && !telegramSignup ? t("Welcome back") : t("Create your account")}
          </p>
          <h2>
            {codeVerified
              ? codeVerified.hasPassword ? t("Choose a new password.") : t("Create your password.")
              : codeSent
              ? t("Check your phone.")
              : session?.user?.id
              ? t("Verify your phone.")
              : authMode === "email-login" && !telegramSignup ? t("Sign in to Mesob.") : t("Let's make it personal.")}
          </h2>
          {telegramSignup ? (
            <div className="telegram-signup">
              <button type="button" className="button button-dark telegram-signup-button" disabled={authBusy} onClick={() => void signUpWithTelegram()}>
                <span aria-hidden="true">✈</span> {authBusy ? t("Signing in…") : t("Continue with Telegram")}
              </button>
              <small>{t("We take your name and phone number from Telegram. When it asks to share your number, tap Share.")}</small>
              {!session?.user?.id && (
                <div className="auth-switch">
                  <button type="button" className="text-button" onClick={() => { setError(""); setAuthMode("email-login"); setTelegramPasswordLogin(true); }}>{t("Already have an account?")} <b>{t("Sign in with your password")}</b></button>
                </div>
              )}
            </div>
          ) : !codeSent && !session?.user?.id && authMode !== "phone" ? (
            authMode === "email-signup" ? (
              <form className="phone-signin-form" onSubmit={registerWithEmail} noValidate>
                <label className="field-label">{t("Your full name")}
                  <input value={name} onChange={(event) => setName(event.target.value)} maxLength={limits.personName.max} autoComplete="name" {...emailSignupForm.field("name", "signup")} />
                  <FieldError idPrefix="signup" name="name" message={emailSignupForm.errors.name} />
                </label>
                <label className="field-label">{t("Email")}
                  <input type="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="name@example.com" {...emailSignupForm.field("email", "signup")} />
                  <FieldError idPrefix="signup" name="email" message={emailSignupForm.errors.email} />
                </label>
                <label className="field-label">{t("Password")}
                  <PasswordInput value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} autoComplete="new-password" maxLength={limits.accountPassword.max} {...emailSignupForm.field("password", "signup")} />
                  <PasswordStrengthMeter value={emailPassword} />
                  {emailSignupForm.errors.password
                    ? <FieldError idPrefix="signup" name="password" message={emailSignupForm.errors.password} />
                    : <FieldHint>{t("At least {min} characters.", { min: limits.accountPassword.min })}</FieldHint>}
                </label>
                <label className="field-label">{t("Confirm password")}
                  <PasswordInput value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" maxLength={limits.accountPassword.max} {...emailSignupForm.field("confirmPassword", "signup")} />
                  <FieldError idPrefix="signup" name="confirmPassword" message={emailSignupForm.errors.confirmPassword} />
                </label>
                <SubmitButton busy={authBusy} busyLabel={t("Creating your account…")}>{t("Create account")}</SubmitButton>
                <p className="form-footnote">{t("You'll verify a phone number before your first order.")}</p>
                <div className="auth-switch">
                  <button type="button" className="text-button" onClick={() => { setError(""); emailSignupForm.reset(); setAuthMode("email-login"); }}>{t("Already have an account?")} <b>{t("Sign in")}</b></button>
                  <button type="button" className="text-button" onClick={() => { setError(""); emailSignupForm.reset(); setAuthMode("phone"); }}>{t("Sign up with phone instead")}</button>
                </div>
              </form>
            ) : (
              <form className="phone-signin-form" onSubmit={signInWithEmail} noValidate>
                <label className="field-label">{t("Email or phone number")}
                  <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" placeholder={t("name@example.com or 0912 345 678")} {...signInForm.field("login", "signin")} />
                  <FieldError idPrefix="signin" name="login" message={signInForm.errors.login} />
                </label>
                <label className="field-label">{t("Password")}
                  <PasswordInput value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} autoComplete="current-password" {...signInForm.field("password", "signin")} />
                  <FieldError idPrefix="signin" name="password" message={signInForm.errors.password} />
                </label>
                <SubmitButton busy={authBusy} busyLabel={t("Signing in…")}>{t("Sign in")}</SubmitButton>
                {inTelegram ? (
                  <div className="auth-switch">
                    <button type="button" className="text-button" onClick={() => { setError(""); signInForm.reset(); setTelegramPasswordLogin(false); }}>{t("New to Mesob?")} <b>{t("Continue with Telegram")}</b></button>
                  </div>
                ) : (
                  <div className="auth-switch">
                    <button type="button" className="text-button" onClick={() => { setError(""); signInForm.reset(); setAuthMode("phone"); }}>{t("New to Mesob?")} <b>{t("Create an account")}</b></button>
                    <button type="button" className="text-button" onClick={() => { setError(""); signInForm.reset(); setAuthMode("phone"); }}>{t("Forgot your password?")} <b>{t("Reset it with a phone code")}</b></button>
                  </div>
                )}
                {googleOAuthEnabled && !inNativeApp && (
                  <>
                    <div className="signin-divider"><span>{t("or continue with")}</span></div>
                    <button type="button" className="google-demo-button" onClick={() => void signInWithGoogle()}>
                      <span className="google-mark">G</span> {t("Continue with Google")}
                    </button>
                  </>
                )}
              </form>
            )
          ) : !codeSent ? (
            <>
              <form className="phone-signin-form" onSubmit={requestPhoneCode} noValidate>
                <label className="field-label">{t("Your full name")}
                  <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("How should we say hello?")} maxLength={limits.personName.max} autoComplete="name" {...phoneForm.field("name", "phone")} />
                  <FieldError idPrefix="phone" name="name" message={phoneForm.errors.name} />
                </label>
                <label className="field-label">{t("Phone number")}
                  <input type="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="0912 345 678" autoComplete="tel" {...phoneForm.field("phone", "phone")} />
                  {phoneForm.errors.phone
                    ? <FieldError idPrefix="phone" name="phone" message={phoneForm.errors.phone} />
                    : <FieldHint>{t("We'll text you a 6-digit code. Ethiopian numbers can start with 09 or 07.")}</FieldHint>}
                </label>
                <SubmitButton busy={authBusy} busyLabel={t("Sending code…")}>{t("Send phone code")}</SubmitButton>
              </form>
              {!session?.user?.id && googleOAuthEnabled && !inNativeApp && (
                <>
                  <div className="signin-divider"><span>{t("or sign up with")}</span></div>
                  <button type="button" className="google-demo-button" onClick={() => void signInWithGoogle()}>
                    <span className="google-mark">G</span> {t("Sign up with Google")}
                  </button>
                </>
              )}
              {!session?.user?.id && (
                <div className="auth-switch">
                  <button type="button" className="text-button" onClick={() => { setError(""); phoneForm.reset(); setAuthMode("email-login"); }}>{t("Already have an account?")} <b>{t("Sign in")}</b></button>
                  <button type="button" className="text-button" onClick={() => { setError(""); phoneForm.reset(); setAuthMode("email-signup"); }}>{t("Sign up with email instead")}</button>
                </div>
              )}
            </>
          ) : codeVerified ? (
            <form className="phone-signin-form" onSubmit={finishPhoneSignup} noValidate>
              <p className="demo-code-note" aria-live="polite">
                {codeVerified.existingAccount
                  ? codeVerified.hasPassword
                    ? t("{phone} already has a Mesob account. Choose a new password to sign in. It replaces your old one.", { phone })
                    : t("{phone} already has a Mesob account. Set a password so you can sign in with your phone number next time.", { phone })
                  : t("Next time, sign in with {phone} and this password.", { phone })}
              </p>
              <label className="field-label">{t("Password")}
                <PasswordInput value={phonePassword} onChange={(event) => setPhonePassword(event.target.value)} autoComplete="new-password" maxLength={limits.accountPassword.max} autoFocus {...phonePasswordForm.field("password", "phonepw")} />
                <PasswordStrengthMeter value={phonePassword} />
                {phonePasswordForm.errors.password
                  ? <FieldError idPrefix="phonepw" name="password" message={phonePasswordForm.errors.password} />
                  : <FieldHint>{t("At least {min} characters. A short sentence is easy to remember.", { min: limits.accountPassword.min })}</FieldHint>}
              </label>
              <label className="field-label">{t("Confirm password")}
                <PasswordInput value={phonePasswordConfirm} onChange={(event) => setPhonePasswordConfirm(event.target.value)} autoComplete="new-password" maxLength={limits.accountPassword.max} {...phonePasswordForm.field("confirmPassword", "phonepw")} />
                <FieldError idPrefix="phonepw" name="confirmPassword" message={phonePasswordForm.errors.confirmPassword} />
              </label>
              <input type="text" value={phone} autoComplete="username" readOnly hidden />
              <SubmitButton busy={authBusy} busyLabel={t("Creating your account…")}>{codeVerified.existingAccount ? t("Save password and sign in") : t("Create account")}</SubmitButton>
              <div className="auth-switch">
                <button type="button" className="text-button" onClick={() => { setCodeVerified(null); setCodeSent(false); setCode(""); setDemoCode(""); setPhonePassword(""); setPhonePasswordConfirm(""); setError(""); phonePasswordForm.reset(); setChallengePurpose(null); }}>{t("Start over with another number")}</button>
              </div>
            </form>
          ) : (
            <form className="phone-signin-form otp-verification-form" onSubmit={verifyPhoneCode} noValidate>
              <p className="demo-code-note" aria-live="polite">
                {demoCode
                  ? t("Test mode: your code is {code}. No SMS was sent to {phone}.", { code: demoCode, phone })
                  : t("We sent a 6-digit code to {phone}. It expires in 10 minutes.", { phone })}
              </p>
              <label className="field-label">{t("Verification code")}
                <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" maxLength={6} autoFocus {...otpForm.field("code", "otp")} />
                <FieldError idPrefix="otp" name="code" message={otpForm.errors.code} />
              </label>
              <SubmitButton busy={authBusy} busyLabel={t("Verifying…")}>{challengePurpose === "signup" ? t("Verify and continue") : t("Verify phone")}</SubmitButton>
              <div className="auth-switch">
                <button type="button" className="text-button" disabled={resendIn > 0 || authBusy} onClick={() => void sendPhoneCode(challengePurpose || "signup")}>
                  {resendIn > 0 ? t("Resend code in {seconds}s", { seconds: resendIn }) : t("Resend code")}
                </button>
                <button type="button" className="text-button" onClick={() => { setCodeSent(false); setCode(""); setDemoCode(""); setError(""); otpForm.reset(); setChallengePurpose(null); }}>{t("Change phone number")}</button>
              </div>
            </form>
          )}
          {!telegramSignup && <p className="demo-warning">
            {session?.user?.id
              ? t("Verify your phone number to complete setup and place orders.")
              : authMode === "email-login"
                ? t("Sign in with your email or phone number and password.")
                : codeVerified
                  ? t("Your password keeps your account safe. You'll use it with your phone number to sign in.")
                  : t("Sign up with your phone number: we text you a code, then you create a password.")}
          </p>}
        </section>
      ) : view === "orders" && customer ? (
        <section className="account-content" id="orders">
          <div className="account-summary">
            <div>
              <p className="eyebrow">{customer.provider === "google" ? t("Signed in with Google") : customer.provider === "telegram" ? t("Signed in with Telegram") : customer.provider === "email" ? (customer.email ? t("Signed in with email and password") : t("Signed in with phone and password")) : t("Signed in with verified phone")}</p>
              <h2>{customer.email || customer.phone}</h2>
              <p>{customer.name} · {customer.phone}</p>
            </div>
            <button type="button" className="button button-outline" onClick={() => void handleSignOut()}>{t("Sign out")}</button>
          </div>
          <div className="orders-heading">
            <div><p className="eyebrow">{t("The happy anticipation")}</p><h2>{t("Your orders")} <span>{customerOrders.length}</span></h2></div>
            <a className="text-button" href="/">{t("Find another gift")} <span>→</span></a>
          </div>
          {customerOrders.length === 0 ? (
            <div className="orders-empty"><span>♡</span><h3>{t("No orders just yet.")}</h3><p>{t("Your gifts and delivery updates will find a home here.")}</p><a className="button button-dark" href="/">{t("Browse the shop")} <span>↗</span></a></div>
          ) : (
            <div className="customer-order-list">
              {customerOrders.map((order) => (
                <article className={`customer-order${selectedOrder === order.id ? " selected" : ""}`} key={order.id} id={`order-${order.id}`}>
                  <div className="customer-order-heading">
                    <div><span className="order-number">{order.orderNumber}</span><span className="order-date">{new Date(order.placedAt).toLocaleDateString(dateLocale, { dateStyle: "long" })}</span></div>
                    <span className={`status-pill status-${order.status.toLowerCase()}`}>{t(order.status)}</span>
                    <button type="button" className="text-button order-details-open" onClick={() => setDetailsOrderId(order.id)}>{t("Details")} ⤢</button>
                  </div>
                  <div className="customer-order-products">
                    {order.items.map((item, index) => (
                      <div className="customer-order-item" key={`${order.id}-${item.id}-${index}`}>
                        <button type="button" className="order-item-picture" onClick={() => setDetailsOrderId(order.id)} aria-label={t("See the order in full")}><ProductMedia src={item.image} alt="" /></button>
                        <span>{t(item.name)} <small>× {formatQuantity(item.quantity, item.unit)}</small>{item.contents && <small className="order-option order-package-contents">🧺 {item.contents.map((content) => `${formatQuantity(content.quantity, content.unit)} ${t(content.name)}`).join(" · ")}</small>}{item.options && Object.entries(item.options).map(([name, value]) => <small className="order-option" key={name}>{t(name)}: {t(value)}</small>)}</span>
                        <b>{orderMoney(order, lineTotal(item.price, item.quantity))}</b>
                      </div>
                    ))}
                  </div>
                  {order.service && (
                    <section className="order-service" aria-label={t("Booked service")}>
                      <p className="eyebrow">🎀 {order.service.status === "done" ? t("Service finished") : t("Booked service")}</p>
                      <b>{order.service.name}</b>
                      <span>📅 {bookingTime(order.service.startsAt, lang)}</span>
                      {order.service.includes.length > 0 && <span>{order.service.includes.join(" + ")}</span>}
                      <span>📍 {order.service.businessName}{order.service.businessPhone && <> · <a href={`tel:${order.service.businessPhone}`}>{order.service.businessPhone}</a></>}</span>
                      {order.service.status === "booked" && order.paymentStatus !== "pending" && order.paymentStatus !== "cancelled" && (
                        <div className="service-code"><small>{t("Service code")}</small><b>{order.service.code}</b><span>{order.service.forSelf
                          ? t("Show it when you get there.")
                          : order.service.recipientTextedAt
                            ? t("We texted it to {name}.", { name: order.delivery?.recipientName.split(" ")[0] || t("the recipient") })
                            : t("{name} wasn't texted. Give them this code yourself.", { name: order.delivery?.recipientName.split(" ")[0] || t("the recipient") })}</span></div>
                      )}
                      {order.service.stars
                        ? <span><Stars count={order.service.stars} /> {order.service.ratingLink && <a href={order.service.ratingLink}>{t("Change it")}</a>}</span>
                        : order.service.ratingLink && <a className="button button-outline" href={order.service.ratingLink}>{t("Rate this service")} <span>★</span></a>}
                      {order.ride && <RideSummary ride={order.ride} recipient={order.delivery?.recipientName.split(" ")[0]} />}
                    </section>
                  )}
                  {order.sellers && (
                    <OrderSellers orderId={order.id} sellers={order.sellers} delivered={order.status === "Delivered"}
                      placed={order.paymentStatus !== "pending" && order.paymentStatus !== "cancelled"} />
                  )}
                  {order.gift && (
                    <section className="customer-gift-message" aria-label={t("Gift message preview")}>
                      <div className="customer-gift-preview">
                        <p className="eyebrow">{t("Your private gift message")}</p>
                        <h3>{t("For {name}", { name: order.gift.recipient })}</h3>
                        <p className="customer-gift-for">{t("Attached to {items}", { items: order.items.map((item) => item.name).join(", ") })}</p>
                        {order.gift.note && <p className="customer-gift-note">{order.gift.note}</p>}
                        <GiftRecording gift={order.gift} />
                        <div className="gift-journey" aria-label={t("Gift message progress")}>
                          <span className="done">✓ {t("Message saved")}</span>
                          {!order.service && <span className={order.giftRecipientNotifiedAt ? "done" : ""}>{order.giftRecipientNotifiedAt ? `✓ ${t("{name} was texted", { name: order.gift.recipient.split(" ")[0] })}` : `○ ${t("Not texted (surprise)")}`}</span>}
                          <span className={order.status === "Delivered" ? "done" : ""}>{order.status === "Delivered" ? "✓" : "○"} {t("Gift delivered")}</span>
                          <span className={order.giftOpenedAt ? "done" : ""}>{order.giftOpenedAt ? "✓" : "○"} {order.giftOpenedAt ? t("Opened {date}", { date: new Date(order.giftOpenedAt).toLocaleString(dateLocale, { dateStyle: "medium", timeStyle: "short" }) }) : t("Not opened yet")}</span>
                          <span className={order.gift.replies?.length ? "done" : ""}>{order.gift.replies?.length ? `♥ ${t("They said thank you")}` : `○ ${t("No thank-you yet")}`}</span>
                        </div>
                        <GiftReplies gift={order.gift} />
                        <small className="customer-gift-unlock">
                          {t("Recipient access opens {date}.", { date: new Date(order.gift.unlockAt).toLocaleString(dateLocale, { dateStyle: "medium", timeStyle: "short" }) })}{" "}
                          {t("Your preview is private to your account. After delivery, they scan the QR card and we text them a code to open it.")}
                        </small>
                      </div>
                      <aside className="customer-gift-qr">
                        <GiftQrCard giftId={order.gift.id} recipientName={order.gift.recipient.split(" ")[0]} compact />
                        <a href={`/gift/${encodeURIComponent(order.gift.id)}`} target="_blank" rel="noreferrer">{t("Open recipient page")} ↗</a>
                      </aside>
                    </section>
                  )}
                  <div className="delivery-progress" aria-label={t("Delivery status: {status}", { status: t(order.status) })}>
                    {orderStatuses.map((status, index) => {
                      const currentIndex = orderStatuses.indexOf(order.status);
                      return (
                        <div className={`delivery-step${index <= currentIndex ? " complete" : ""}`} key={status}>
                          <span className="delivery-dot">{index < currentIndex || (index === currentIndex && order.status === "Delivered") ? "✓" : index + 1}</span>
                          <span>{t(status)}</span>
                        </div>
                      );
                    })}
                  </div>
                  {order.paymentStatus !== "cancelled" && (order.status === "Delivered" ? (
                    <details className="tracking-history">
                      <summary>{t("Delivery timeline")}</summary>
                      <OrderTracking orderId={order.id} />
                    </details>
                  ) : <OrderTracking orderId={order.id} />)}
                  {order.delivery && (
                    <div className="customer-delivery-address">
                      <span>{t("DELIVERING TO")}</span>
                      <b>{order.delivery.recipientName} · {order.delivery.phone}</b>
                      <p>{order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}, {order.delivery.city}, {order.delivery.region}{order.delivery.postalCode ? ` ${order.delivery.postalCode}` : ""}, {order.delivery.country}</p>
                      {deliveryMapLink(order.delivery) && (
                        <a className="map-link" href={deliveryMapLink(order.delivery)!} target="_blank" rel="noreferrer">📍 {t("Pinned location on map")}</a>
                      )}
                      {order.delivery.locationConfirmedAt && <span className="route-confirmed-badge">✓ {t("{name} confirmed the delivery location", { name: order.delivery.recipientName.split(" ")[0] })}</span>}
                    </div>
                  )}
                  {order.status === "Delivered" && <p className="delivered-banner">✓ {order.service ? order.items.some((item) => !item.isService) ? t("The gift is at {name}.", { name: order.service.businessName }) : t("Done at {name}.", { name: order.service.businessName }) : t("Delivered and confirmed by {name} with their phone code.", { name: order.delivery?.recipientName || t("the recipient") })}</p>}
                  {order.trackingNumber && <p className="tracking-info">{t("Carrier tracking:")} <b>{order.trackingNumber}</b></p>}
                  {order.sale && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Holiday sale")} · {t(order.sale.name)}</span>
                      <b>{t("{percent}% off", { percent: order.sale.percent })}</b>
                    </div>
                  )}
                  {order.rideFee !== undefined && order.ride && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("{class} ride", { class: t(rideClassNames[order.ride.class]) })}{order.ride.roundTrip ? ` · ${t("there and back")}` : ""}</span>
                      <b>{formatMoney(convertFromEtb(order.rideFee, { currency: order.currency || "ETB", etbPerUsd: order.exchangeRate ?? null }), order.currency || "ETB")}</b>
                    </div>
                  )}
                  {order.extraShippingPaid !== undefined && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Extra shipping (new location)")}</span>
                      <b>{formatMoney(order.extraShippingPaid, "ETB")}</b>
                    </div>
                  )}
                  {order.keepsakeFee !== undefined && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("QR keepsake in epoxy")}</span>
                      <b>{formatMoney(convertFromEtb(order.keepsakeFee, { currency: order.currency || "ETB", etbPerUsd: order.exchangeRate ?? null }), order.currency || "ETB")}</b>
                    </div>
                  )}
                  {order.serviceCharge !== undefined && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Mesob service charge")}</span>
                      <b>{formatMoney(convertFromEtb(order.serviceCharge, { currency: order.currency || "ETB", etbPerUsd: order.exchangeRate ?? null }), order.currency || "ETB")}</b>
                    </div>
                  )}
                  {order.promo && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Promo code {code}", { code: order.promo.code })} · {t("{percent}% off", { percent: order.promo.percent })}</span>
                      <b>−{formatMoney(convertFromEtb(order.promo.discount, { currency: order.currency || "ETB", etbPerUsd: order.exchangeRate ?? null }), order.currency || "ETB")}</b>
                    </div>
                  )}
                  {order.spendDiscount && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Spend discount · {percent}% off", { percent: order.spendDiscount.percent })}</span>
                      <b>−{formatMoney(convertFromEtb(order.spendDiscount.discount, { currency: order.currency || "ETB", etbPerUsd: order.exchangeRate ?? null }), order.currency || "ETB")}</b>
                    </div>
                  )}
                  {order.paymentFee !== undefined && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Chapa transaction fee")}</span>
                      <b>{formatMoney(order.paymentFee, "ETB")}</b>
                    </div>
                  )}
                  {order.shippingFee !== undefined && (
                    <div className="customer-order-total customer-order-shipping">
                      <span>{t("Shipping")}{order.shippingKm !== undefined ? ` · ${t("{km} km", { km: order.shippingKm })}` : ""}</span>
                      <b>{formatMoney(convertFromEtb(order.shippingFee, { currency: order.currency || "ETB", etbPerUsd: order.exchangeRate ?? null }), order.currency || "ETB")}</b>
                    </div>
                  )}
                  <div className="customer-order-total">
                    <span>{t("Order total")}{order.paymentStatus ? <small className={`payment-pill payment-${order.paymentStatus}`}>{t(paymentLabels[order.paymentStatus] || order.paymentStatus)}</small> : null}</span>
                    <b>{formatMoney(order.amountDue ?? order.items.reduce((sum, item) => sum + lineTotal(item.price, item.quantity), (order.shippingFee ?? 0) + (order.serviceCharge ?? 0) + (order.rideFee ?? 0) + (order.keepsakeFee ?? 0) + (order.paymentFee ?? 0) - (order.promo?.discount ?? 0) - (order.spendDiscount?.discount ?? 0)), order.currency || "ETB")}</b>
                  </div>
                  <ExtraShippingPay order={order} />
                  {order.currency === "USD" && order.exchangeRate && (
                    <p className="order-rate-note">{t("Charged in US dollars at the National Bank of Ethiopia rate of {rate} per USD{date}.", { rate: formatMoney(order.exchangeRate, "ETB"), date: order.exchangeRateDate ? ` (${order.exchangeRateDate})` : "" })}</p>
                  )}
                  {order.paymentStatus === "pending" && (
                    <div className="order-pay-again">
                      <p>{t("This order is waiting for payment. It's held for 2 hours, then cancelled.")}</p>
                      <button type="button" className="button button-dark" disabled={payingOrderId === order.id} onClick={() => void payAgain(order.id)}>
                        {payingOrderId === order.id ? t("Opening the payment page…") : <>{order.paymentMethod === "payo" ? t("Pay now with Payo") : t("Pay now")} <span>↗</span></>}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

        </section>
      ) : view === "notifications" && session?.user?.id ? (
        <section className="account-content" id="notifications">
          {!notificationsLoaded ? (
            !error && <div className="orders-empty"><MesobLoader /></div>
          ) : notifications.length === 0 ? (
            <div className="orders-empty"><span>🔔</span><h3>{t("No notifications yet.")}</h3><p>{t("Order updates, thank-you replies and news from Mesob will show up here.")}</p></div>
          ) : (
            <section className="account-notifications notifications-page" aria-label={t("Notifications")}>
              <div className="notifications-heading">
                <p className="eyebrow">{t("{count} unread", { count: notifications.filter((item) => !item.readAt).length })}</p>
                {notifications.some((item) => !item.readAt) && <button type="button" className="text-button" onClick={() => void markAllNotificationsRead()}>{t("Mark all read")}</button>}
              </div>
              {notifications.map((notification) => (
                <article className={`account-notification clickable${notification.readAt ? " read" : ""} event-${notification.eventType || "update"}`} key={notification.id}
                  role="link" tabIndex={0} onClick={() => openNotification(notification)}
                  onKeyDown={(event) => { if (event.key === "Enter") openNotification(notification); }}>
                  <span className="notification-icon" aria-hidden="true">{notificationIcons[notification.eventType || ""] || "•"}</span>
                  <p>{(lang === "am" && notification.messageAm) || t(notification.message)}</p>
                  <span>{new Date(notification.createdAt).toLocaleString(dateLocale)}</span>
                  {!notification.readAt && <button type="button" onClick={(event) => { event.stopPropagation(); void markNotificationRead(notification); }}>{t("Mark read")}</button>}
                </article>
              ))}
            </section>
          )}
        </section>
      ) : view === "invite" && session?.user?.id ? (
        <InviteFriends />
      ) : view === "saved" ? (
        <SavedProducts />
      ) : view === "dates" && session?.user?.id ? (
        <DatesToRemember />
      ) : view === "messages" && customer ? (
        <>
          <ReceivedGifts />
          {(ordersLoaded || !error) && <GiftMessages orders={ordersLoaded ? customerOrders : null} />}
        </>
      ) : view === "orders" || view === "messages" || view === "notifications" ? (
        <section className="orders-empty">
          <span>♡</span>
          <h3>{session?.user?.id ? t("Verify your phone to see your orders.") : view === "messages" ? t("Sign in to hear your gift messages.") : view === "notifications" ? t("Sign in to see your notifications.") : t("Sign in to track your orders.")}</h3>
          <p>{session?.user?.id
            ? t("Complete phone verification to view your order history and delivery updates.")
            : t("Sign in with the account you used to place your order.")}</p>
          <a className="button button-dark" href={view === "messages" ? "/account?return=/account/messages" : view === "notifications" ? "/account?return=/account/notifications" : "/account"}>{session?.user?.id ? t("Verify phone") : t("Sign in")} <span>↗</span></a>
        </section>
      ) : view === "invite" ? (
        <section className="orders-empty">
          <h3>{t("Sign in to invite friends.")}</h3>
          <p>{t("Your friends save on their first gift, and you get a reward.")}</p>
          <a className="button button-dark" href="/account?return=/account/invite">{t("Sign in")} <span>↗</span></a>
        </section>
      ) : view === "dates" ? (
        <section className="orders-empty">
          <h3>{t("Sign in to keep your dates.")}</h3>
          <p>{t("We'll remind you of birthdays and holidays before they come.")}</p>
          <a className="button button-dark" href="/account?return=/account/dates">{t("Sign in")} <span>↗</span></a>
        </section>
      ) : view !== "home" && !session?.user?.id ? (
        <section className="orders-empty">
          <h3>{t("Sign in to manage your account.")}</h3>
          <p>{t("Your profile and security settings are available after you sign in.")}</p>
          <a className="button button-dark" href="/account">{t("Sign in")} <span>↗</span></a>
        </section>
      ) : null}
      <footer className="portal-footer"><a href="/">← {t("Back to the shop")}</a><a href="/delivery">{t("Delivery person portal")}</a></footer>
    </main>
  );
}
