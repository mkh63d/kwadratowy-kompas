/** An address can say anything; what is not a known view gives the fallback. */
export function viewFrom<View extends string>(
  value: string | null,
  views: Record<View, unknown>,
  fallback: NoInfer<View>,
): View {
  return value !== null && Object.hasOwn(views, value)
    ? (value as View)
    : fallback;
}
