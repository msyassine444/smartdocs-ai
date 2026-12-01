import { BLOKBAY_SUPPORTED_ASSETS, isBlokbayConfigured } from "./blokbay.js";
import { getPayPalMode, isPayPalConfigured } from "./paypal.js";
import { isStripeConfigured } from "./stripe.js";

/**
 * Extensible payment gateway registry: adding a new provider only requires registering
 * its metadata and handler without rebuilding subscription logic.
 */
export function getRegisteredGateways() {
  const blokbay = isBlokbayConfigured();
  const paypal = isPayPalConfigured();
  const stripe = isStripeConfigured();

  return {
    billingConfigured: blokbay || paypal || stripe,
    blokbay,
    blokbayAssets: BLOKBAY_SUPPORTED_ASSETS,
    paypal,
    paypalMode: paypal ? getPayPalMode() : null,
    stripe,
    providers: [
      {
        id: "blokbay",
        nameAr: "العملات الرقمية (Blokbay)",
        nameEn: "Crypto (Blokbay)",
        enabled: blokbay,
        supportsRefund: false,
        supportsCancel: true,
        type: "one_time_30d"
      },
      {
        id: "paypal",
        nameAr: "PayPal",
        nameEn: "PayPal",
        enabled: paypal,
        mode: paypal ? getPayPalMode() : null,
        supportsRefund: false,
        supportsCancel: true,
        type: "one_time_30d"
      },
      {
        id: "stripe",
        nameAr: "البطاقة البنكية (Stripe)",
        nameEn: "Card (Stripe)",
        enabled: stripe,
        supportsRefund: true,
        supportsCancel: true,
        type: "subscription"
      }
    ]
  };
}
