"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { QRCodeSVG } from "qrcode.react";
import ProfileMenu from "../components/ProfileMenu";
import { customerStorageKey } from "../lib/shop";
import type { CustomerAccount, ShopOrder } from "../lib/shop";

const orderStatuses = ["Placed", "Processing", "Shipped", "Delivered"] as const;
const maxProfileSourceBytes = 10 * 1024 * 1024;
const maxProfileImageCharacters = 600_000;
type AccountNotification = { id: string; orderId: string; message: string; createdAt: string; readAt: string | null };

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

function getAccountDestination(returnTo: string | null): string {
  if (returnTo === "checkout") return "/?checkout=1";
  if (returnTo === "/delivery") return "/delivery";
  if (returnTo && /^\/gift\/[\w-]+$/.test(returnTo)) return returnTo;
  return "/account/orders";
}

export default function AccountView({ view }: { view: "home" | "profile" | "security" | "orders" }) {
  const { data: session, status, update } = useSession();
  const googleOAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true";
  const [orders, setOrders] = useState<ShopOrder[]>([]);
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
  const [error, setError] = useState("");
  const [selectedOrder, setSelectedOrder] = useState("");
  const [notice, setNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileImageBusy, setProfileImageBusy] = useState(false);
  const customer = useMemo<CustomerAccount | null>(
    () => session?.user?.id && session.user.phoneVerified
      ? {
        id: session.user.id,
        name: session.user.name || "Mesbo customer",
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
    if (view !== "home" || !customer) return;
    const returnTo = new URL(window.location.href).searchParams.get("return");
    window.location.replace(getAccountDestination(returnTo));
  }, [customer, view]);

  useEffect(() => {
    setSelectedOrder(new URL(window.location.href).searchParams.get("order") || "");
  }, []);

  useEffect(() => {
    if (!session?.user?.id) return;
    if (session.user.name) setProfileName(session.user.name);
    setProfileImage(session.user.profileImage);
  }, [session?.user?.id, session?.user?.name, session?.user?.profileImage]);

  useEffect(() => {
    if (view !== "orders" || !customer) {
      setOrders([]);
      setNotifications([]);
      return;
    }
    let active = true;
    void fetch("/api/orders")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your orders couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The orders response was invalid.");
        if (active) setOrders(result as ShopOrder[]);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Your orders couldn't be loaded.");
      });
    void fetch("/api/notifications")
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error("Your notifications couldn't be loaded.");
        if (!Array.isArray(result)) throw new Error("The notifications response was invalid.");
        if (active) setNotifications(result as AccountNotification[]);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Your notifications couldn't be loaded.");
      });
    return () => { active = false; };
  }, [customer?.id, view]);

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

  async function sendPhoneCode(purpose: "signup" | "profile") {
    if (!name.trim() || !phone.trim()) {
      setError("Enter your full name and phone number first.");
      return;
    }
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
      setError("");
      setNotice("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "We couldn't send a verification code.");
    }
  }

  async function signInWithGoogle() {
    await signIn("google", { callbackUrl: window.location.href });
  }

  async function signInWithEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const result = await signIn("email-password", {
      email,
      password: emailPassword,
      redirect: false,
    });
    if (result?.error) {
      setError("Email or password is incorrect, or sign-in is temporarily locked.");
      return;
    }
    const refreshed = await update();
    if (!refreshed?.user?.id) {
      setError("Your account sign-in could not be confirmed.");
      return;
    }
    setEmailPassword("");
    if (refreshed.user.roles.includes("admin")) {
      window.location.assign("/admin");
      return;
    }
    if (refreshed.user.phoneVerified) {
      window.location.assign(
        getAccountDestination(new URL(window.location.href).searchParams.get("return")),
      );
      return;
    }
    setAuthMode("phone");
  }

  async function registerWithEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (emailPassword !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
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
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmNewPassword) {
      setError("The new passwords do not match.");
      return;
    }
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
      if (completingInitialPasswordChange && refreshed?.user?.roles.includes("admin")) {
        window.location.assign("/admin");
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
    void sendPhoneCode(session?.user?.id ? "profile" : "signup");
  }

  async function verifyPhoneCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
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
            name: authenticatedUser.name || "Mesbo customer",
            ...(authenticatedUser.email ? { email: authenticatedUser.email } : {}),
            ...(authenticatedUser.phone ? { phone: authenticatedUser.phone } : {}),
            provider: authenticatedUser.authMethod,
          } satisfies CustomerAccount),
        );
        setCodeSent(false);
        setCode("");
        setDemoCode("");
        setNotice("Your phone number is verified. You can now shop and place an order.");
        const returnTo = new URL(window.location.href).searchParams.get("return");
        window.location.href = getAccountDestination(returnTo);
      } catch (verifyError) {
        setError(verifyError instanceof Error ? verifyError.message : "We couldn't verify that phone number.");
      }
      return;
    }
    const result = await signIn("phone-otp", {
      phone,
      code,
      name,
      redirect: false,
    });
    if (result?.error) {
      setError("That code is invalid or expired. Request a new code and try again.");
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
        name: authenticatedUser.name || "Mesbo customer",
        ...(authenticatedUser.email ? { email: authenticatedUser.email } : {}),
        ...(authenticatedUser.phone ? { phone: authenticatedUser.phone } : {}),
        provider: authenticatedUser.authMethod,
      } satisfies CustomerAccount),
    );
    const returnTo = new URL(window.location.href).searchParams.get("return");
    window.location.href = getAccountDestination(returnTo);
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

  if (status === "loading") {
    return <main className="portal-shell"><p className="eyebrow">Loading your account…</p></main>;
  }

  return (
    <main className="portal-shell">
      <header className="portal-header">
        <a className="wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <nav className="portal-nav">
          <a href="/">Shop</a>
          <ProfileMenu />
        </nav>
      </header>
      <section className="portal-hero">
        <p className="eyebrow"><span className="eyebrow-mark">✳</span> {view === "home" ? "Your little corner" : view === "profile" ? "Profile settings" : view === "security" ? "Account security" : "Order tracking"}</p>
        <h1>
          {view === "home"
            ? customer ? `Hello, ${customer.name.split(" ")[0]}.` : "A little account,"
            : view === "profile" ? "Your details."
              : view === "security" ? "Your account, protected."
                : "Your orders."}
          <br />
          <em>{view === "home" ? customer ? "your orders." : "a lot of lovely." : view === "orders" ? "on their way." : "made personal."}</em>
        </h1>
        <p>
          {view === "home"
            ? "Sign in with your email or phone and password, or sign up with your phone or Google. Verify a phone number before checkout."
            : view === "profile" ? "Update your name and profile picture."
              : view === "security" ? "Manage your password and keep your account secure."
                : "Follow each gift’s delivery progress and see updates from Mesbo."}
        </p>
      </section>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {session?.user?.id && (view === "profile" || view === "security") && (
        <section
          className="account-settings account-settings-single"
          id={view === "profile" ? "account-settings" : "account-security"}
        >
          {view === "profile" && (
            <section className="profile-settings">
            <p className="eyebrow">Your profile</p>
            <h2>Account details</h2>
            <form className="phone-signin-form" onSubmit={(event) => void updateProfile(event)}>
              <div className="profile-picture-editor">
                {profileImage
                  ? <img src={profileImage} alt="Your profile" />
                  : <span aria-hidden="true">{profileName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("")}</span>}
                <div>
                  <label className="field-label">Profile picture
                    <input type="file" accept="image/*" onChange={chooseProfileImage} disabled={profileImageBusy} />
                  </label>
                  <small>Images are resized and saved as a private JPEG, up to 450 KB.</small>
                  {profileImage && <button type="button" className="text-button" onClick={() => setProfileImage(null)}>Remove picture</button>}
                </div>
              </div>
              <label className="field-label">Full name
                <input value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={70} autoComplete="name" required />
              </label>
              <label className="field-label">Email
                <input value={session.user.email || "Not connected"} readOnly />
              </label>
              <label className="field-label">Phone number
                <input value={session.user.phone || "Not verified"} readOnly />
              </label>
              <button type="submit" className="button button-dark" disabled={profileBusy || profileImageBusy}>{profileImageBusy ? "Preparing picture…" : profileBusy ? "Saving…" : "Save profile"} <span>→</span></button>
            </form>
            </section>
          )}
          {view === "security" && (
            <section className="profile-security">
            <p className="eyebrow">Account security</p>
            <h2>{session.user.mustChangePassword ? "Change your temporary password" : "Set or change password"}</h2>
            {session.user.mustChangePassword && <p className="form-error">Set a new password before accessing your account features.</p>}
            {!session.user.email && !session.user.phoneVerified && <p className="demo-warning">Verify a phone number before setting a password.</p>}
            <form className="phone-signin-form" onSubmit={(event) => void updatePassword(event)}>
              {!session.user.mustChangePassword && (
                <label className="field-label">Current password
                  <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" />
                </label>
              )}
              <label className="field-label">New password
                <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={12} required />
              </label>
              <label className="field-label">Confirm new password
                <input type="password" value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} autoComplete="new-password" minLength={12} required />
              </label>
              <button type="submit" className="button button-dark" disabled={passwordBusy || (!session.user.email && !session.user.phoneVerified)}>{passwordBusy ? "Saving…" : "Update password"}</button>
            </form>
            </section>
          )}
        </section>
      )}

      {view === "home" && !customer && session?.user?.mustChangePassword ? (
        <section className="signin-card">
          <p className="eyebrow">One last setup step</p>
          <h2>Change your temporary password.</h2>
          <p className="demo-warning">Your admin access will be enabled as soon as you set a new password.</p>
          <a className="button button-dark" href="/account/security">Go to account security <span>↗</span></a>
        </section>
      ) : view === "home" && !customer ? (
        <section className="signin-card">
          <p className="eyebrow">
            {codeSent
              ? "Phone verification"
              : session?.user?.id
              ? "Finish setting up your account"
              : authMode === "email-login" ? "Welcome back" : "Create your account"}
          </p>
          <h2>
            {codeSent
              ? "Check your phone."
              : session?.user?.id
              ? "Verify your phone."
              : authMode === "email-login" ? "Sign in to Mesbo." : "Let's make it personal."}
          </h2>
          {!codeSent && !session?.user?.id && authMode !== "phone" ? (
            <form className="phone-signin-form" onSubmit={authMode === "email-signup" ? registerWithEmail : signInWithEmail}>
              {authMode === "email-signup" && (
                <label className="field-label">Your full name
                  <input value={name} onChange={(event) => setName(event.target.value)} maxLength={70} autoComplete="name" required />
                </label>
              )}
              <label className="field-label">{authMode === "email-signup" ? "Email" : "Email or phone number"}
                <input type={authMode === "email-signup" ? "email" : "text"} value={email} onChange={(event) => setEmail(event.target.value)} autoComplete={authMode === "email-signup" ? "email" : "username"} placeholder={authMode === "email-login" ? "Email or +251 912 345 678" : undefined} required />
              </label>
              <label className="field-label">Password
                <input type="password" value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} autoComplete={authMode === "email-signup" ? "new-password" : "current-password"} minLength={authMode === "email-signup" ? 12 : undefined} required />
              </label>
              {authMode === "email-signup" && (
                <>
                  <label className="field-label">Confirm password
                    <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={12} required />
                  </label>
                  <p className="demo-warning">Use at least 12 characters. Verify your phone number before checkout.</p>
                </>
              )}
              <button type="submit" className="button button-dark">
                {authMode === "email-signup" ? "Create email account" : "Sign in"} <span>→</span>
              </button>
              {authMode === "email-login" ? (
                <button type="button" className="text-button edit-phone" onClick={() => { setError(""); setAuthMode("phone"); }}>
                  New to Mesbo? Sign up
                </button>
              ) : (
                <>
                  <button type="button" className="text-button edit-phone" onClick={() => { setError(""); setAuthMode("email-login"); }}>
                    Already have an account? Sign in
                  </button>
                  <button type="button" className="text-button edit-phone" onClick={() => { setError(""); setAuthMode("phone"); }}>
                    Sign up with phone instead
                  </button>
                </>
              )}
              {authMode === "email-login" && googleOAuthEnabled && (
                <>
                  <div className="signin-divider"><span>or continue with</span></div>
                  <button type="button" className="google-demo-button" onClick={() => void signInWithGoogle()}>
                    <span className="google-mark">G</span> Continue with Google
                  </button>
                </>
              )}
            </form>
          ) : !codeSent ? (
            <>
              <form className="phone-signin-form" onSubmit={requestPhoneCode}>
                <label className="field-label">Your full name
                  <input value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we say hello?" maxLength={70} autoComplete="name" required />
                </label>
                <label className="field-label">Phone number
                  <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+251 912 345 678" autoComplete="tel" required />
                </label>
                <button type="submit" className="button button-dark">Send phone code <span>→</span></button>
              </form>
              {!session?.user?.id && googleOAuthEnabled && (
                <>
                  <div className="signin-divider"><span>or sign up with</span></div>
                  <button type="button" className="google-demo-button" onClick={() => void signInWithGoogle()}>
                    <span className="google-mark">G</span> Sign up with Google
                  </button>
                </>
              )}
              {!session?.user?.id && (
                <>
                  <button type="button" className="text-button edit-phone" onClick={() => { setError(""); setAuthMode("email-login"); }}>
                    Already have an account? Sign in
                  </button>
                  <button type="button" className="text-button edit-phone" onClick={() => { setError(""); setAuthMode("email-signup"); }}>
                    Sign up with email and password
                  </button>
                </>
              )}
            </>
          ) : (
            <form className="phone-signin-form otp-verification-form" onSubmit={verifyPhoneCode}>
              <p className="demo-code-note" aria-live="polite">
                {demoCode
                  ? <>Use the verification code <b>{demoCode}</b> sent to <b>{phone}</b>. This local test mode does not send SMS.</>
                  : <>We sent a 6-digit verification code to <b>{phone}</b>. It expires in 10 minutes.</>}
              </p>
              <label className="field-label">Verification code
                <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Enter 6-digit code" minLength={6} maxLength={6} pattern="[0-9]{6}" autoFocus required />
              </label>
              <button type="submit" className="button button-dark">Verify phone <span>→</span></button>
              <button type="button" className="text-button edit-phone" onClick={() => { setCodeSent(false); setCode(""); setDemoCode(""); setError(""); setChallengePurpose(null); }}>Change phone number</button>
            </form>
          )}
          <p className="demo-warning">
            {session?.user?.id
              ? "Verify your phone number to complete setup and place orders."
              : authMode === "email-login"
                ? "Sign in with your email or phone number and password."
                : "Sign up with your phone number and a one-time code, or continue with Google."}
          </p>
        </section>
      ) : view === "orders" && customer ? (
        <section className="account-content" id="orders">
          <div className="account-summary">
            <div>
              <p className="eyebrow">Signed in with {customer.provider === "google" ? "Google" : customer.provider === "email" ? "email and password" : "verified phone"}</p>
              <h2>{customer.email || customer.phone}</h2>
              <p>{customer.name} · {customer.phone}</p>
            </div>
            <button type="button" className="button button-outline" onClick={() => void handleSignOut()}>Sign out</button>
          </div>
          <div className="orders-heading">
            <div><p className="eyebrow">The happy anticipation</p><h2>Your orders <span>{customerOrders.length}</span></h2></div>
            <a className="text-button" href="/">Find another gift <span>→</span></a>
          </div>
          {notifications.length > 0 && (
            <section className="account-notifications" aria-label="Delivery notifications">
              <p className="eyebrow">Delivery updates</p>
              {notifications.map((notification) => (
                <article className={`account-notification${notification.readAt ? " read" : ""}`} key={notification.id}>
                  <p>{notification.message}</p>
                  <span>{new Date(notification.createdAt).toLocaleString()}</span>
                  {!notification.readAt && <button type="button" onClick={() => void markNotificationRead(notification)}>Mark read</button>}
                </article>
              ))}
            </section>
          )}
          {customerOrders.length === 0 ? (
            <div className="orders-empty"><span>♡</span><h3>No orders just yet.</h3><p>Your gifts and delivery updates will find a home here.</p><a className="button button-dark" href="/">Browse the shop <span>↗</span></a></div>
          ) : (
            <div className="customer-order-list">
              {customerOrders.map((order) => (
                <article className={`customer-order${selectedOrder === order.id ? " selected" : ""}`} key={order.id}>
                  <div className="customer-order-heading">
                    <div><span className="order-number">{order.orderNumber}</span><span className="order-date">{new Date(order.placedAt).toLocaleDateString([], { dateStyle: "long" })}</span></div>
                    <span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span>
                  </div>
                  <div className="customer-order-products">
                    {order.items.map((item, index) => (
                      <div className="customer-order-item" key={`${order.id}-${item.id}-${index}`}>
                        <img src={item.image} alt="" />
                        <span>{item.name} <small>× {item.quantity}</small>{item.options && Object.entries(item.options).map(([name, value]) => <small className="order-option" key={name}>{name}: {value}</small>)}</span>
                        <b>${(item.price * item.quantity).toFixed(2)}</b>
                      </div>
                    ))}
                  </div>
                  {order.gift && (
                    <section className="customer-gift-message" aria-label="Gift message preview">
                      <div className="customer-gift-preview">
                        <p className="eyebrow">Your private gift message</p>
                        <h3>For {order.gift.recipient}</h3>
                        <p className="customer-gift-for">Attached to {order.items.map((item) => item.name).join(", ")}</p>
                        {order.gift.note && <p className="customer-gift-note">{order.gift.note}</p>}
                        {order.gift.mediaType === "video" ? (
                          <video
                            className="customer-gift-media"
                            src={`/api/account/gifts/${encodeURIComponent(order.gift.id)}/media`}
                            controls
                            playsInline
                            preload="metadata"
                          />
                        ) : (
                          <audio
                            className="customer-gift-audio"
                            src={`/api/account/gifts/${encodeURIComponent(order.gift.id)}/media`}
                            controls
                            preload="metadata"
                          />
                        )}
                        <small className="customer-gift-unlock">
                          Recipient access opens {new Date(order.gift.unlockAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.
                          Your preview is private to your account.
                        </small>
                      </div>
                      <aside className="customer-gift-qr">
                        {siteOrigin && <QRCodeSVG value={`${siteOrigin}/gift/${encodeURIComponent(order.gift.id)}`} size={116} level="M" includeMargin />}
                        <b>Recipient QR</b>
                        <span>Scan to open the private gift page. The recipient signs in and enters your password after the release time.</span>
                        <a href={`/gift/${encodeURIComponent(order.gift.id)}`} target="_blank" rel="noreferrer">Open recipient page ↗</a>
                      </aside>
                    </section>
                  )}
                  <div className="delivery-progress" aria-label={`Delivery status: ${order.status}`}>
                    {orderStatuses.map((status, index) => {
                      const currentIndex = orderStatuses.indexOf(order.status);
                      return (
                        <div className={`delivery-step${index <= currentIndex ? " complete" : ""}`} key={status}>
                          <span className="delivery-dot">{index < currentIndex ? "✓" : index + 1}</span>
                          <span>{status}</span>
                        </div>
                      );
                    })}
                  </div>
                  {order.delivery && (
                    <div className="customer-delivery-address">
                      <span>DELIVERING TO</span>
                      <b>{order.delivery.recipientName} · {order.delivery.phone}</b>
                      <p>{order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}, {order.delivery.city}, {order.delivery.region} {order.delivery.postalCode}, {order.delivery.country}</p>
                    </div>
                  )}
                  {order.trackingNumber && <p className="tracking-info">Carrier tracking: <b>{order.trackingNumber}</b></p>}
                  <div className="customer-order-total"><span>Order total</span><b>${order.items.reduce((sum, item) => sum + item.price * item.quantity, 0).toFixed(2)}</b></div>
                </article>
              ))}
            </div>
          )}
          <p className="demo-warning">Your verified account, orders, and delivery progress are stored in PostgreSQL.</p>
        </section>
      ) : view === "orders" ? (
        <section className="orders-empty">
          <span>♡</span>
          <h3>{session?.user?.id ? "Verify your phone to see your orders." : "Sign in to track your orders."}</h3>
          <p>{session?.user?.id
            ? "Complete phone verification to view your order history and delivery updates."
            : "Sign in with the account you used to place your order."}</p>
          <a className="button button-dark" href="/account">{session?.user?.id ? "Verify phone" : "Sign in"} <span>↗</span></a>
        </section>
      ) : view !== "home" && !session?.user?.id ? (
        <section className="orders-empty">
          <h3>Sign in to manage your account.</h3>
          <p>Your profile and security settings are available after you sign in.</p>
          <a className="button button-dark" href="/account">Sign in <span>↗</span></a>
        </section>
      ) : null}
      <footer className="portal-footer"><a href="/">← Back to the shop</a><a href="/delivery">Delivery person portal</a></footer>
    </main>
  );
}
