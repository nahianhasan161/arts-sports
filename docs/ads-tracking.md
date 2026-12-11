# বিজ্ঞাপনের tracking: কী আছে, কী করতে হবে

শেষ আপডেট: ২০২৬-১২-১১

## কোন কাজে কোন event যায়

| Customer কী করল | Meta | TikTok | GA4 |
|---|---|---|---|
| Product বা custom jersey পাতা দেখল | ViewContent | ViewContent | view_item |
| Custom jersey-তে design দিল | CustomizeProduct | CustomizeProduct | customize_product |
| Cart-এ দিল | AddToCart | AddToCart | add_to_cart |
| Checkout খুলল | InitiateCheckout | InitiateCheckout | begin_checkout |
| Payment-এর ধরন বাছল | AddPaymentInfo | AddPaymentInfo | add_payment_info |
| COD order দিল, বা custom jersey request পাঠাল | Lead | Lead | generate_lead |
| Online-এ টাকা দিল | Purchase | Purchase | purchase |
| Call / WhatsApp / Messenger-এ চাপ দিল | Contact | Contact | contact |

Meta আর TikTok-এ প্রতিটা event দুই দিক থেকে যায় (browser আর আমাদের server), একই ID দিয়ে, তাই একবারই গোনা হয়।
GA4-এ server থেকে শুধু Purchase যায়।

## ১. Env key (GitHub → Settings → Environments → production → `APP_ENV`)

`APP_ENV` পুরোটা একসাথে বদলাতে হয়, তাই পুরো env file-টাই আবার বসাবেন।

| Key | কোথায় পাবেন |
|---|---|
| `NEXT_PUBLIC_CLARITY_ID` | clarity.microsoft.com → New project → Settings → Overview → Project ID |
| `TIKTOK_EVENTS_ACCESS_TOKEN` | TikTok Events Manager → pixel → Settings → Events API → Generate access token |
| `TIKTOK_TEST_EVENT_CODE` | **live-এ ফাঁকা রাখুন।** Code থাকলে TikTok server event গোনে না |
| `GA4_API_SECRET` | GA4 → Admin → Data streams → Measurement Protocol API secrets |
| `NEXT_PUBLIC_GOOGLE_ADS_ID`, `..._PURCHASE_LABEL`, `..._LEAD_LABEL` | Google Ads → Goals → Conversions (Google ads শুরু করার সময়) |

Deploy-এর পর `https://artssportsbd.com/api/e` খুলুন। ঠিক থাকলে `meta`, `tiktok`, `ga4` = `true`, আর দুটো `test_mode` = `false`।

## ২. Meta

1. Events Manager → "Arts Sports Website" → **Test events**: site-এ একটা product দেখুন, cart-এ দিন। প্রতিটা event-এ Browser আর Server দুটোই আসবে, একটা "Deduplicated" দেখাবে।
2. Business settings → Brand safety → Domains: `artssportsbd.com` verify করা আছে কিনা দেখুন।
3. Catalogue (`Arts_Sports_All_Catelog`) আগেই pixel-এর সাথে যুক্ত, feed রোজ আপডেট হয়। কয়েক দিন পর match rate দেখুন।
4. Ad-এর URL parameters:
   `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}`

## ৩. TikTok

1. Events Manager → pixel → Test events দিয়ে একবার মিলিয়ে নিন।
2. Catalogue: `https://artssportsbd.com/feeds/google.xml` (রোজ আপডেট), তারপর pixel-এর সাথে যুক্ত করুন।
3. Ad-এর URL parameters:
   `utm_source=tiktok&utm_medium=paid&utm_campaign=__CAMPAIGN_NAME__&utm_content=__CID_NAME__`

## ৪. GA4 আর Google Ads

1. GA4 → Admin → Events: `generate_lead`-কে key event করুন (`purchase` আগেই আছে)।
2. GA4 → Admin → Product links: Google Ads আর Search Console যুক্ত করুন।
3. Merchant Center-এ feed: `https://artssportsbd.com/feeds/google.xml`।

## ৫. কোন event-এ campaign চালাবেন

COD order "Lead" হিসেবে যায়, তাই "Purchase"-এ optimize করলে platform প্রায় কোনো order দেখবে না।

- **Custom jersey:** Leads campaign, event **Lead**।
- **Product, TikTok:** Sales campaign-এ TikTok Lead নেয় না। তাই **InitiateCheckout** বা AddPaymentInfo দিয়ে চালান।
- **Product, Meta:** আগে InitiateCheckout; order বাড়লে Lead।
- Product-এর Sales campaign বড় করতে চাইলে COD order-কে Purchase হিসেবে পাঠানোই ভালো। সিদ্ধান্ত বদলালে code-এ ছোট একটা বদল লাগবে।

## ৬. Heatmap (Clarity)

Checkout, order, account আর order-খোঁজার পাতার লেখা recording-এ ঢাকা থাকে। Recordings-এ "Smart events" দিয়ে (যেমন AddToCart, Lead) বেছে দেখা যায়।

## ৭. Google Tag Manager আর Stape

Container `GTM-KML65WCG` আর load হয় না, কারণ ওতে একই Meta Pixel আর GA4 ছিল, তাই এক event কয়েকবার গোনা হতো।
নতুন ব্যবস্থা কয়েক দিন ঠিক চললে Stape server বন্ধ করতে পারেন। GTM-এ আবার Meta বা GA4 tag বসাবেন না।
