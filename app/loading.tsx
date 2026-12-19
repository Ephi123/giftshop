import MesobLoader from "./components/MesobLoader";

// Next.js shows this while any page of the shop loads.
export default function Loading() {
  return <main className="page-loading"><MesobLoader page /></main>;
}
