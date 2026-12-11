# বিজ্ঞাপনের tracking: কী আছে, কী করতে হবে

শেষ আপডেট: ২০২৬-১২-১১

## কোন কাজে কোন event যায়

| Customer কী করল | Meta | TikTok | GA4 |
|---|---|---|---|
| Product বা custom jersey পাতা দেখল | ViewContent | ViewContent | view_item |
| Custom jersey-তে design দিল | CustomizeProduct | CustomizeProduct | customize_product |
| কিছু খুঁজল (search) | Search | Search | search |
| Wishlist-এ রাখল | AddToWishlist | AddToWishlist | add_to_wishlist |
| Cart-এ দিল | AddToCart | AddToCart | add_to_cart |
| Checkout খুলল | InitiateCheckout | InitiateCheckout | begin_checkout |
| Payment-এর ধরন বাছল, বা আগের বাছাইটাই রেখে order দিল | AddPaymentInfo | AddPaymentInfo | add_payment_info |
| COD order দিল, বা custom jersey request পাঠাল | Lead | Lead | generate_lead |
| Online-এ টাকা দিল | Purchase | Purchase | purchase |
| Call / WhatsApp / Messenger-এ চাপ দিল | Contact | Contact | contact |
| নতুন account খুলল | CompleteRegistration | CompleteRegistration | sign_up |

মাঝের ছোট ধাপগুলো শুধু GA4 আর Clarity-তে যায়:

| GA4 event | কখন | সাথে কী যায় |
|---|---|---|
| view_item_list | Shop-এ product-এর তালিকা দেখল | `item_list_name`, `results` |
| select_item | তালিকা থেকে product-এ ঢুকল | `item_list_name` |
| view_cart / remove_from_cart | Cart খুলল / কিছু বাদ দিল | product, দাম |
| add_shipping_info | Checkout-এ phone আর ঠিকানা পূরণ হলো | `shipping_tier` |
| checkout_error | Order নেওয়া গেল না | `reason`, `fields` (কোন ঘর ফাঁকা) |
| payment_result | bKash/Nagad popup বন্ধ হলো | `outcome` |
| custom_jersey_contact / custom_jersey_error | Form-এ যোগাযোগ পূরণ হলো / কোথায় আটকাল | `at` |

Meta আর TikTok-এ প্রতিটা event দুই দিক থেকে যায় (browser আর আমাদের server), একই ID দিয়ে, তাই একবারই গোনা হয়।
GA4-এ server থেকে শুধু Purchase যায়।

## ১. Env key (GitHub → Settings → Environments → production → `APP_ENV`)

`APP_ENV` পুরোটা একসাথে বদলাতে হয়, তাই পুরো env file-টাই আবার বসাবেন।

| Key | কোথায় পাবেন |
|---|---|
| `NEXT_PUBLIC_CLARITY_ID` | কিছু করতে হবে না: live site-এর ID (`zril3xaw9s`) deploy নিজেই বসায়। অন্য project চাইলে এখানে দিন |
| `TIKTOK_EVENTS_ACCESS_TOKEN` | TikTok Events Manager → pixel → Settings → Events API → Generate access token |
| `META_CAPI_TEST_EVENT_CODE`, `TIKTOK_TEST_EVENT_CODE` | কিছু করতে হবে না: live site-এর deploy এগুলো নিজেই বাদ দেয়। শুধু `dev` site-এ কাজ করে |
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
2. GA4 → Admin → Custom definitions → Create custom dimension (Event scope): `reason`, `fields`, `at`, `outcome`। না করলে report-এ কারণগুলো দেখা যায় না।
3. GA4 → Explore → Funnel exploration, ধাপ: `view_item` → `add_to_cart` → `begin_checkout` → `add_shipping_info` → `add_payment_info` → `generate_lead` বা `purchase`। কোন ধাপে কতজন চলে যায় এখানে দেখা যাবে।
4. GA4 → Admin → Product links: Google Ads আর Search Console যুক্ত করুন।
5. Merchant Center-এ feed: `https://artssportsbd.com/feeds/google.xml`।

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
Server-side tracking এখন আমাদের নিজের Cloudflare-এ চলে (`/api/e`), তাই Stape-এর মাসিক request limit আর লাগে না।
নতুন ব্যবস্থা কয়েক দিন ঠিক চললে Stape server বন্ধ করতে পারেন। GTM-এ আবার Meta বা GA4 tag বসাবেন না।
