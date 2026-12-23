"use client";

import { useEffect, useState } from "react";
import { getProductBySlug, getVariantCombos } from "@/lib/services/products";
import { sortSizes } from "@/lib/size-order";
import { roundPercent } from "@/lib/pricing";
import { ProductDetailClient, type ProductDetailClientProps } from "./ProductDetailClient";

/**
 * The product page's buy box with live price, stock, colours, sizes and pictures.
 *
 * The page itself is a file saved at deploy (served by the guard Worker, so
 * shoppers never wake the Next.js Worker), so its price and stock are as old
 * as the last publish. Right after it opens, this reads the product and its
 * colour/size stock straight from Supabase and shows those instead. A POS
 * sale therefore shows as "out of stock" here at once. Checkout re-checks
 * price and stock on the server either way. Pictures come along too: one that
 * was rotated or replaced has a new address, and the saved page still names
 * the old file. A colour or size added after the last publish shows here too.
 */
export function LiveProduct(props: ProductDetailClientProps) {
  const { product } = props;
  const [live, setLive] = useState<Pick<ProductDetailClientProps, "product" | "combos" | "discountPercent"> | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getProductBySlug(product.slug), getVariantCombos(product.id)])
      .then(([fresh, combos]) => {
        if (cancelled || !fresh || fresh.id !== product.id) return;
        const discount = roundPercent(
          fresh.discount_percent ??
            (fresh.original_price && fresh.price && fresh.original_price > fresh.price
              ? ((fresh.original_price - fresh.price) / fresh.original_price) * 100
              : 0)
        );
        setLive({
          product: {
            ...product,
            price: fresh.price,
            original_price: fresh.original_price,
            discount_percent: fresh.discount_percent,
            stock: fresh.stock,
            sizes: sortSizes(fresh.sizes ?? [], (x) => x.size),
            colors: fresh.colors ?? [],
            default_variant: fresh.default_variant,
            // Both or neither: colours point at pictures by file name.
            ...(fresh.images?.length ? { images: fresh.images, color_images: fresh.color_images } : {}),
          },
          // An empty answer would hide every pair, so keep the saved ones then.
          combos: combos.length > 0 || (props.combos ?? []).length === 0 ? combos : props.combos,
          discountPercent: discount,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Once per product page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id, product.slug]);

  return <ProductDetailClient {...props} {...(live ?? {})} />;
}
