// Runs once when the server starts. Starts the timer that emails new notifications
// (app/lib/server/notificationEmails.ts). Only on the Node.js server: written as an
// if-block so Next.js leaves the database code out of the edge build.

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startNotificationEmails } = await import("./app/lib/server/notificationEmails");
    startNotificationEmails();
  }
}
