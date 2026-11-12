const paths = {
  settings: "M4 7h16M4 17h16M8 4v6M16 14v6",
  tasks: "m4 6 2 2 4-4M4 12l2 2 4-4M4 18l2 2 4-4M14 6h7M14 12h7M14 18h7",
  calendar:
    "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 14h2M14 14h2M8 18h2",
  money: "M3 6h17v14H3zM3 6V4h14v2M16 11h5v5h-5z",
  whiteboard: "M4 3h16v14H4zM8 21l4-4 4 4M8 12l3-5 2 4 3-3",
  search: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  plus: "M12 5v14M5 12h14",
  arrow: "M5 12h14m-5-5 5 5-5 5",
  leaf: "M20 4C10 2 3 7 5 14c2 7 14 6 15-10ZM4 21 15 10",
} as const;
export function Icon({
  name,
  size = 20,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
