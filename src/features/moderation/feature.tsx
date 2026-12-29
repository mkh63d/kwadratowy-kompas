import { PanelPage } from "../../app/PanelPage";
import { LazyNewEntry } from "./LazyNewEntry";

export default [
  {
    path: "/panel/wpisy/nowy",
    order: 100,
    element: (
      <PanelPage title="Nowy wpis" minRole="moderator">
        <LazyNewEntry />
      </PanelPage>
    ),
  },
];
