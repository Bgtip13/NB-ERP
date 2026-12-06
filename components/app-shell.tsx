'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import * as Icons from 'lucide-react';
import { useAuthActions } from '@convex-dev/auth/react';
import { groups, hrefOf, itemBySlug, MenuItem } from '@/lib/modules';
import { itemVisible } from '@/lib/menu-access';
import { MeProvider, useCan } from './me-context';
import { ChangePasswordDialog } from './change-password-dialog';

type Tab = { href: string; label: string };
const DASH: Tab = { href: '/', label: 'Dashboard' };
const KIND_CLASS: Record<string, string> = { transaction: 'tile-green', master: 'tile-blue', setting: 'tile-orange', report: 'tile-purple' };
const TILE_ICON: Record<string, string> = {
  transaction: 'FileText', master: 'Users', setting: 'Settings2', report: 'ChartNoAxesCombined',
};
const LABEL_ICON: Record<string, string> = {
  'Pengguna': 'UserRoundCog', 'Akses Grup': 'ShieldCheck', 'Hak Akses': 'ShieldCheck', 'Preferensi': 'SlidersHorizontal',
  'Penomoran': 'ListOrdered', 'Desain Cetakan': 'Printer', 'Info Perusahaan': 'Building2', 'Periode Akuntansi': 'CalendarRange',
  'Saldo Awal': 'Scale', 'Jurnal Umum': 'Table2', 'Daftar Akun': 'BookMarked', 'Pelanggan': 'UserRound', 'Pemasok': 'Truck',
  'Barang & Jasa': 'Package', 'Gudang': 'Warehouse', 'Faktur Penjualan': 'ReceiptText', 'Faktur Pembelian': 'ReceiptText',
  'Penerimaan': 'HandCoins', 'Pembayaran': 'Banknote', 'Transfer Bank': 'ArrowLeftRight', 'Log Aktivitas': 'History',
  'Neraca': 'Landmark', 'Laba Rugi': 'TrendingUp', 'Buku Besar': 'BookOpen', 'Neraca Saldo': 'Scale',
};
const Ico = ({ name, size = 22 }: { name: string; size?: number }) => {
  const C = (Icons as any)[name] || Icons.Circle; return <C size={size} strokeWidth={1.6} />;
};

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname(); const router = useRouter();
  const { signOut } = useAuthActions();
  const { me, can, isAdmin } = useCan();
  const [tabs, setTabs] = useState<Tab[]>(() => {
    // Dibuka langsung lewat URL: tab halaman itu langsung ada.
    const item = pathname.startsWith('/modul/') ? itemBySlug(pathname.split('/')[2] || '') : undefined;
    return item ? [DASH, { href: pathname, label: item.label }] : [DASH];
  });
  const [flyout, setFlyout] = useState<string | null>(null);
  const [userMenu, setUserMenu] = useState(false);
  const [pwDialog, setPwDialog] = useState(false);
  const [search, setSearch] = useState(''); const [searchOpen, setSearchOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  const visibleGroups = useMemo(() => groups.map(g => ({ ...g, items: g.items.filter(i => itemVisible(i, can, isAdmin)) })).filter(g => g.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me]);

  // Tab mengikuti rute aktif (disesuaikan saat render, bukan di dalam effect).
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname); setFlyout(null); setUserMenu(false);
    if (pathname.startsWith('/modul/')) {
      const item = itemBySlug(pathname.split('/')[2] || '');
      if (item && !tabs.some(x => x.href === pathname)) setTabs([...tabs, { href: pathname, label: item.label }]);
    }
  }
  useEffect(() => {
    const close = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) { setFlyout(null); setUserMenu(false); } };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFlyout(null); setUserMenu(false); setSearchOpen(false); } };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);

  function closeTab(href: string) {
    const idx = tabs.findIndex(t => t.href === href);
    const next = tabs.filter(t => t.href !== href);
    setTabs(next);
    if (pathname === href) router.push((next[Math.max(0, idx - 1)] || DASH).href);
  }
  const found: MenuItem[] = useMemo(() => {
    const q = search.trim().toLowerCase(); if (!q) return [];
    return visibleGroups.flatMap(g => g.items).filter(i => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)).slice(0, 12);
  }, [search, visibleGroups]);

  if (me === undefined) return <div className="ac-loading">Memuat NB ERP…</div>;
  if (me === null) return (
    <div className="ac-loading"><div>Akun tidak aktif atau belum terdaftar.<br />
      <button className="ac-btn primary" onClick={() => signOut().then(() => router.replace('/login'))}>Keluar</button></div></div>
  );
  const initials = me.name.split(' ').map(s => s[0]).slice(0, 2).join('').toUpperCase();
  const open = visibleGroups.find(g => g.name === flyout);

  return (
    <div className="ac-app" ref={wrap}>
      <header className="ac-top">
        <div className="ac-logo"><span className="ac-logo-mark">N</span><b>NB ERP</b><small>{me.companyName}</small></div>
        <div className="ac-top-right">
          <div className="ac-search">
            <button className="ac-ico" title="Cari menu" onClick={() => setSearchOpen(v => !v)}><Icons.Search size={17} /></button>
            {searchOpen && <div className="ac-search-pop"><input autoFocus placeholder="Cari menu…" value={search} onChange={e => setSearch(e.target.value)} />
              {found.map(i => <Link key={i.label} href={hrefOf(i.label)} onClick={() => { setSearchOpen(false); setSearch(''); }}>{i.label}<small>{i.group}</small></Link>)}
              {search && !found.length && <div className="ac-empty-s">Tidak ada menu yang cocok.</div>}</div>}
          </div>
          <button className="ac-ico" title="Bantuan"><Icons.CircleHelp size={17} /></button>
          <button className="ac-ico" title="Notifikasi"><Icons.Bell size={17} /></button>
          <div className="ac-user">
            <button className="ac-user-btn" onClick={() => setUserMenu(v => !v)}>
              <span><b>{me.name}</b><small>{me.accessType === 'administrator' ? 'ADMIN' : (me.accessGroupName || 'OPERATOR').toUpperCase()}</small></span>
              <i className="ac-avatar">{initials}</i><Icons.ChevronDown size={13} />
            </button>
            {userMenu && <div className="ac-user-pop">
              <div className="ac-user-info"><b>{me.name}</b><small>{me.email}</small><small>{me.accessType === 'administrator' ? 'Administrator' : `Operator · ${me.accessGroupName ?? '-'}`}</small></div>
              <button onClick={() => { setPwDialog(true); setUserMenu(false); }}><Icons.KeyRound size={15} /> Ganti Kata Sandi</button>
              <button onClick={() => signOut().then(() => { router.replace('/login'); router.refresh(); })}><Icons.LogOut size={15} /> Keluar</button>
              <div className="ac-version">NB ERP v{process.env.NEXT_PUBLIC_APP_VERSION}</div>
            </div>}
          </div>
        </div>
      </header>

      <aside className="ac-rail" aria-label="Menu utama">
        {visibleGroups.map(g => (
          <button key={g.name} title={g.name} aria-label={g.name} className={'ac-rail-btn' + (flyout === g.name ? ' active' : '')}
            onClick={() => setFlyout(flyout === g.name ? null : g.name)}><Ico name={g.icon} size={19} /></button>
        ))}
      </aside>

      {open && (
        <div className="ac-flyout" role="menu">
          <h3>{open.name}</h3>
          <div className="ac-tiles">
            {open.items.map(i => (
              <Link key={i.label} href={hrefOf(i.label)} role="menuitem" className={'ac-tile ' + (KIND_CLASS[i.kind || 'master'])}>
                <Ico name={LABEL_ICON[i.label] || TILE_ICON[i.kind || 'master']} /><span>{i.label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="ac-tabs" role="tablist">
        {tabs.map(t => (
          <div key={t.href} role="tab" aria-selected={pathname === t.href} className={'ac-tab' + (pathname === t.href ? ' active' : '')}>
            <Link href={t.href}>{t.label}</Link>
            {t.href !== '/' && <button onClick={() => closeTab(t.href)} aria-label={`Tutup ${t.label}`}><Icons.X size={12} /></button>}
          </div>
        ))}
      </div>

      <main className="ac-main"><div className="content">{children}</div></main>
      {pwDialog && <ChangePasswordDialog onClose={() => setPwDialog(false)} />}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return <MeProvider><Shell>{children}</Shell></MeProvider>;
}
