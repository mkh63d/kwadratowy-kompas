import { PanelPage } from "../../app/PanelPage";
import {
  LazyEntryList,
  LazyEntryPage,
  LazyNewEntry,
  LazyQueue,
} from "./LazyScreens";

export default [
  {
    path: "/panel",
    order: 100,
    links: [
      { place: "footer", label: "Panel", minRole: "moderator" },
      { place: "panel", label: "Kolejka", minRole: "moderator" },
    ],
    element: (
      <PanelPage title="Kolejka" minRole="moderator">
        <LazyQueue />
      </PanelPage>
    ),
  },
  {
    path: "/panel/wpisy",
    order: 101,
    links: [{ place: "panel", label: "Wpisy", minRole: "moderator" }],
    element: (
      <PanelPage title="Wpisy" minRole="moderator">
        <LazyEntryList />
      </PanelPage>
    ),
  },
  {
    path: "/panel/wpisy/nowy",
    order: 102,
    links: [{ place: "panel", label: "Nowy wpis", minRole: "moderator" }],
    element: (
      <PanelPage title="Nowy wpis" minRole="moderator">
        <LazyNewEntry />
      </PanelPage>
    ),
  },
  {
    path: "/panel/wpisy/:entryId",
    order: 103,
    element: (
      <PanelPage title="Wpis" minRole="moderator">
        <LazyEntryPage />
      </PanelPage>
    ),
  },
];
