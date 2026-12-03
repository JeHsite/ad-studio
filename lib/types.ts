export interface Product {
  name: string;
  url: string;
  price?: number;
  currency?: string;
  description?: string;
  images: string[];
}

export interface TrackingAudit {
  metaPixel: boolean;
  googleTag: boolean;
  googleTagManager: boolean;
  tiktokPixel: boolean;
}

export interface SiteAnalysis {
  url: string;
  fetchedAt: string;
  title: string;
  description: string;
  siteName: string;
  language: string;
  themeColor?: string;
  ogImage?: string;
  logo?: string;
  /** כל המועמדים ללוגו, לפי עדיפות */
  logos?: string[];
  platform: string;
  tracking: TrackingAudit;
  contact: {
    whatsapp?: string;
    instagram?: string;
    facebook?: string;
    tiktok?: string;
    phones: string[];
  };
  headings: string[];
  categories: string[];
  products: Product[];
  priceRange?: { min: number; max: number };
  text: string;
}

/** מה שהמשתמש מוסיף לפני יצירת האסטרטגיה */
export interface Brief {
  goal?: string;
  monthlyBudget?: string;
  location?: string;
  notes?: string;
}
