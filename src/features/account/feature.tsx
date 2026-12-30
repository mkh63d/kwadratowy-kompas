import { AccountPage } from "./AccountPage";

export default {
  path: "/konto",
  order: 90,
  links: [{ place: "account", label: "Konto" }],
  element: <AccountPage />,
};
