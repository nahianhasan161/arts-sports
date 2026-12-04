import { getServerUrl } from "@/lib/config";
import { RETURN_DAYS, SOCIAL_LINKS } from "@/lib/nav";
import type { StoreContact } from "@/lib/store-contact";

/**
 * Who the shop is, on every page. Only what is true of the shop: the same
 * phone, email, pages and return window the site shows. `OnlineStore` is the
 * type Google reads merchant details (returns, contact) from; the knowledge
 * panel and AI answers use the same block.
 */
const site = getServerUrl().replace(/\/+$/, "");

const organizationSchema = (c: StoreContact) => ({
  "@context": "https://schema.org",
  "@type": "OnlineStore",
  "@id": `${site}/#organization`,
  name: "Arts Sports",
  alternateName: "আর্টস স্পোর্টস",
  url: site,
  logo: `${site}/main-logo-arts-sports.webp`,
  image: `${site}/og-cover.jpg`,
  description:
    "Online sports shop in Bangladesh: custom team jerseys with names, numbers and logo from 1 piece, plus jerseys, sportswear and sports accessories. Delivery all over Bangladesh, cash on delivery.",
  telephone: c.phone,
  email: c.email,
  currenciesAccepted: "BDT",
  paymentAccepted: "Cash on delivery, online payment",
  areaServed: { "@type": "Country", name: "Bangladesh" },
  address: {
    "@type": "PostalAddress",
    streetAddress: c.address,
    addressCountry: "BD",
  },
  ...(c.mapUrl && { hasMap: c.mapUrl }),
  knowsAbout: ["Custom jerseys", "Football jerseys", "Cricket jerseys", "Sportswear", "Sports accessories", "Team kits"],
  contactPoint: {
    "@type": "ContactPoint",
    telephone: c.phone,
    contactType: "customer service",
    email: c.email,
    areaServed: "BD",
    availableLanguage: ["bn", "en"],
  },
  hasMerchantReturnPolicy: {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "BD",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: RETURN_DAYS,
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: "https://schema.org/ReturnShippingFees",
    merchantReturnLink: `${site}/returns`,
  },
  ...(SOCIAL_LINKS.length > 0 && { sameAs: SOCIAL_LINKS.map((l) => l.href) }),
});

export function OrganizationSchema({ contact }: { contact: StoreContact }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema(contact)) }}
    />
  );
}
