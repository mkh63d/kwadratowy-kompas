import { EntryPage } from "./EntryPage";
import { NewsPage } from "./NewsPage";

export default [
  { path: "/newsy", navLabel: "Newsy", order: 5, element: <NewsPage /> },
  { path: "/w/:slug", order: 10, element: <EntryPage /> },
];
