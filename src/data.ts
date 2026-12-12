import type { Category, MenuItem, TableMeta } from './types';
import menuCatalog from './menuCatalog.json';

export const CATEGORIES: Category[] = ['Burgers', 'Pizza', 'BBQ', 'Drinks', 'Desserts'];

export const MENU: MenuItem[] = [
  {
    id: 'zinger',
    image: '/menu/zinger.jpg',
    name: menuCatalog.zinger.name,
    category: 'Burgers',
    price: menuCatalog.zinger.price,
    desc: 'Crispy chicken fillet, lettuce, mayo & a toasted sesame bun',
    emoji: '🍔',
    tag: 'Bestseller',
  },
  {
    id: 'beef-cheese',
    image: '/menu/beef-cheese.jpg',
    name: menuCatalog['beef-cheese'].name,
    category: 'Burgers',
    price: menuCatalog['beef-cheese'].price,
    desc: 'Char-grilled beef patty, cheddar, pickles and house sauce',
    emoji: '🧀',
  },
  {
    id: 'chicken-patty',
    image: '/menu/chicken-patty.jpg',
    name: menuCatalog['chicken-patty'].name,
    category: 'Burgers',
    price: menuCatalog['chicken-patty'].price,
    desc: 'Golden chicken patty, fresh salad and tangy chutney',
    emoji: '🥪',
  },
  {
    id: 'double-decker',
    image: '/menu/double-decker.jpg',
    name: menuCatalog['double-decker'].name,
    category: 'Burgers',
    price: menuCatalog['double-decker'].price,
    desc: 'Two fillets, double cheese and jalapeños for big appetites',
    emoji: '🍔',
    tag: 'Spicy',
  },
  {
    id: 'fajita-pizza',
    image: '/menu/fajita-pizza.jpg',
    name: menuCatalog['fajita-pizza'].name,
    category: 'Pizza',
    price: menuCatalog['fajita-pizza'].price,
    desc: 'Medium 9" — fajita chicken, capsicum, onion, mozzarella',
    emoji: '🍕',
    tag: 'Bestseller',
  },
  {
    id: 'tikka-pizza',
    image: '/menu/tikka-pizza.jpg',
    name: menuCatalog['tikka-pizza'].name,
    category: 'Pizza',
    price: menuCatalog['tikka-pizza'].price,
    desc: 'Medium 9" — tandoori tikka chunks with a mint drizzle',
    emoji: '🍕',
  },
  {
    id: 'sicilian',
    image: '/menu/sicilian.jpg',
    name: menuCatalog.sicilian.name,
    category: 'Pizza',
    price: menuCatalog.sicilian.price,
    desc: 'Large 12" — loaded fajita chicken on a thick Sicilian base',
    emoji: '🍕',
  },
  {
    id: 'crown-crust',
    image: '/menu/crown-crust.jpg',
    name: menuCatalog['crown-crust'].name,
    category: 'Pizza',
    price: menuCatalog['crown-crust'].price,
    desc: 'Cheese-stuffed crown crust, smoked chicken and olives',
    emoji: '🍕',
    tag: 'New',
  },
  {
    id: 'seekh',
    image: '/menu/seekh.jpg',
    name: menuCatalog.seekh.name,
    category: 'BBQ',
    price: menuCatalog.seekh.price,
    desc: '4 pcs — charcoal-grilled minced chicken with mint chutney',
    emoji: '🍢',
  },
  {
    id: 'bihari',
    image: '/menu/bihari.jpg',
    name: menuCatalog.bihari.name,
    category: 'BBQ',
    price: menuCatalog.bihari.price,
    desc: 'Slow-marinated bihari beef, grilled on skewers',
    emoji: '🥩',
  },
  {
    id: 'malai',
    image: '/menu/malai.jpg',
    name: menuCatalog.malai.name,
    category: 'BBQ',
    price: menuCatalog.malai.price,
    desc: 'Creamy malai marinade, smoked over charcoal',
    emoji: '🍗',
  },
  {
    id: 'tikka-leg',
    image: '/menu/tikka-leg.jpg',
    name: menuCatalog['tikka-leg'].name,
    category: 'BBQ',
    price: menuCatalog['tikka-leg'].price,
    desc: 'Classic tandoori leg piece with lemon and salad',
    emoji: '🔥',
    tag: 'Spicy',
  },
  {
    id: 'lime-soda',
    image: '/menu/lime-soda.jpg',
    name: menuCatalog['lime-soda'].name,
    category: 'Drinks',
    price: menuCatalog['lime-soda'].price,
    desc: 'Fresh lime, soda water and a pinch of black salt',
    emoji: '🥤',
  },
  {
    id: 'mint-margarita',
    image: '/menu/mint-margarita.jpg',
    name: menuCatalog['mint-margarita'].name,
    category: 'Drinks',
    price: menuCatalog['mint-margarita'].price,
    desc: 'Mint, lemon and crushed ice — a house favourite',
    emoji: '🍹',
    tag: 'Bestseller',
  },
  {
    id: 'soft-drink',
    image: '/menu/soft-drink.jpg',
    name: menuCatalog['soft-drink'].name,
    category: 'Drinks',
    price: menuCatalog['soft-drink'].price,
    desc: 'Chilled bottle — Coke, Sprite or Fanta',
    emoji: '🥫',
  },
  {
    id: 'kashmiri-chai',
    image: '/menu/kashmiri-chai.jpg',
    name: menuCatalog['kashmiri-chai'].name,
    category: 'Drinks',
    price: menuCatalog['kashmiri-chai'].price,
    desc: 'Pink tea with pistachio and a hint of salt',
    emoji: '☕',
  },
  {
    id: 'lava-cake',
    image: '/menu/lava-cake.jpg',
    name: menuCatalog['lava-cake'].name,
    category: 'Desserts',
    price: menuCatalog['lava-cake'].price,
    desc: 'Warm chocolate cake with a molten centre',
    emoji: '🍫',
  },
  {
    id: 'gulab-jamun',
    image: '/menu/gulab-jamun.jpg',
    name: menuCatalog['gulab-jamun'].name,
    category: 'Desserts',
    price: menuCatalog['gulab-jamun'].price,
    desc: 'Warm gulab jamun soaked in cardamom syrup',
    emoji: '🍮',
  },
  {
    id: 'cheesecake',
    image: '/menu/cheesecake.jpg',
    name: menuCatalog.cheesecake.name,
    category: 'Desserts',
    price: menuCatalog.cheesecake.price,
    desc: 'Baked cheesecake, Nutella swirl, hazelnut crumb',
    emoji: '🍰',
    tag: 'New',
  },
  {
    id: 'falooda',
    image: '/menu/falooda.jpg',
    name: menuCatalog.falooda.name,
    category: 'Desserts',
    price: menuCatalog.falooda.price,
    desc: 'Kulfi, falooda noodles, rose syrup and crushed nuts',
    emoji: '🍨',
  },
];

export function setMenuCatalog(items: MenuItem[]): void {
  MENU.splice(0, MENU.length, ...items);
}

export const TABLES: TableMeta[] = [
  { id: 'T1', seats: 2, zone: 'Main Hall' },
  { id: 'T2', seats: 2, zone: 'Main Hall' },
  { id: 'T3', seats: 4, zone: 'Main Hall' },
  { id: 'T4', seats: 4, zone: 'Main Hall' },
  { id: 'T5', seats: 4, zone: 'Terrace' },
  { id: 'T6', seats: 4, zone: 'Terrace' },
  { id: 'T7', seats: 6, zone: 'Terrace' },
  { id: 'T8', seats: 6, zone: 'Family Lounge' },
  { id: 'T9', seats: 8, zone: 'Family Lounge' },
  { id: 'T10', seats: 8, zone: 'Family Lounge' },
];

export const RESTAURANT = {
  name: 'Gillani Hotel and Restaurant',
  shortBrand: 'Gillani Hotel',
  tagline: 'Hotel & Restaurant Smart Operations',
  address: 'Main Boulevard, Gulberg III, Lahore',
  phone: '042-3577 8899',
  ntn: '8842-1190',
  serviceChargePct: 5,
};

export function setWorkspaceBrand(settings: {
  restaurantName: string;
  shortBrand: string;
  tagline: string;
  address: string;
  phone: string;
  ntn: string;
  serviceChargePct: number;
}): void {
  RESTAURANT.name = settings.restaurantName;
  RESTAURANT.shortBrand = settings.shortBrand;
  RESTAURANT.tagline = settings.tagline;
  RESTAURANT.address = settings.address;
  RESTAURANT.phone = settings.phone;
  RESTAURANT.ntn = settings.ntn;
  RESTAURANT.serviceChargePct = settings.serviceChargePct;
}
