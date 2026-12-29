import { PanelPage } from "../../app/PanelPage";
import { LazySwitches } from "./LazySwitches";

export default {
  path: "/panel/przelaczniki",
  order: 104,
  links: [{ place: "panel", label: "Przełączniki", minRole: "admin" }],
  element: (
    <PanelPage title="Przełączniki" minRole="admin">
      <LazySwitches />
    </PanelPage>
  ),
};
