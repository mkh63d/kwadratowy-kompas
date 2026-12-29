import { PanelPage } from "../../app/PanelPage";
import { LazyAccounts } from "./LazyAccounts";

export default {
  path: "/panel/konta",
  order: 111,
  links: [{ place: "panel", label: "Konta", minRole: "admin" }],
  element: (
    <PanelPage title="Konta" minRole="admin">
      <LazyAccounts />
    </PanelPage>
  ),
};
