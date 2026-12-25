const paths = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  down: 'M6 9l6 6 6-6',
  logout: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  orders: 'M7 3h10v18l-2-1-3 1-3-1-2 1zM10 8h4M10 12h4',
  payments: 'M3 6h18v12H3zM3 10h18M7 15h3',
  returns: 'M9 7L4 12l5 5M4 12h11a5 5 0 000-10',
  debtors: 'M12 8v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  accounts: 'M4 10l8-6 8 6zM6 10v8M12 10v8M18 10v8M4 20h16',
  reports: 'M5 20V10M12 20V4M19 20v-7',
  deliveries: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19h.01M17 19h.01',
  products: 'M4 8l8-5 8 5v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  customers: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 15a6 6 0 014 6',
  suppliers: 'M3 21V9l6 4V9l6 4V4h6v17zM8 17h.01M14 17h.01',
  purchases: 'M3 5h3l2 11h11l2-8H7M9 20h.01M18 20h.01',
  users: 'M12 11a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  backups: 'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
};

export function Icon({ name, size = 22 }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
