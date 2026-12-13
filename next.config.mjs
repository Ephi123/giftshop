/** @type {import('next').NextConfig} */
const nextConfig = {
  // Development only. By default `next dev` throws away a page's compiled code a
  // minute after it was last used and keeps just 5 pages. Customers leave for
  // Chapa (and recipients for their SMS) for longer than that, so on their return
  // the page was being rebuilt while the browser already asked for its script,
  // which ended in "ChunkLoadError: Loading chunk … failed (timeout)".
  onDemandEntries: {
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 50,
  },
};

export default nextConfig;
