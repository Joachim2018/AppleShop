const path = require("node:path");
const dotenv = require("dotenv");
const express = require("express");
const Stripe = require("stripe");

dotenv.config({ path: path.join(__dirname, ".env") });

const port = Number(process.env.PORT || 4242);
const stripeSecret = process.env.STRIPE_SECRET;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}
if (!stripeSecret || !/^sk_(test|live)_/.test(stripeSecret)) {
  throw new Error("Set STRIPE_SECRET to a Stripe secret key in .env.");
}

const siteUrl = new URL(process.env.PUBLIC_URL || `http://localhost:${port}`);
if (siteUrl.protocol !== "https:" && siteUrl.hostname !== "localhost") {
  throw new Error("PUBLIC_URL must use HTTPS except on localhost.");
}
if (stripeSecret.startsWith("sk_live_") && siteUrl.protocol !== "https:") {
  throw new Error("Live Stripe keys require an HTTPS PUBLIC_URL.");
}

const stripe = new Stripe(stripeSecret);
const app = express();
const products = {
  crimson: { name: "Crimson Kiss", pack: "4 pack", unitAmount: 800 },
  golden: { name: "Golden Hour", pack: "4 pack", unitAmount: 900 },
  orchard: { name: "Orchard Mix", pack: "6 pack", unitAmount: 1200 },
};

app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));

app.get("/", (request, response) => {
  response.sendFile(path.join(__dirname, "index.html"));
});
app.get("/style.css", (request, response) => {
  response.sendFile(path.join(__dirname, "style.css"));
});
app.get("/script.js", (request, response) => {
  response.sendFile(path.join(__dirname, "script.js"));
});
app.get("/appleTree.jpeg", (request, response) => {
  response.sendFile(path.join(__dirname, "appleTree.jpeg"));
});

app.post("/api/create-checkout-session", async (request, response) => {
  const { items } = request.body || {};
  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    return response.status(400).json({ error: "Your bag is empty or invalid." });
  }

  const quantities = new Map();
  for (const item of items) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !Object.hasOwn(products, item.id) ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 20
    ) {
      return response.status(400).json({ error: "Your bag contains an invalid item." });
    }

    const quantity = (quantities.get(item.id) || 0) + item.quantity;
    if (quantity > 20) {
      return response.status(400).json({ error: "Please order no more than 20 of each item." });
    }
    quantities.set(item.id, quantity);
  }

  const subtotal = [...quantities.entries()].reduce(
    (total, [id, quantity]) => total + products[id].unitAmount * quantity,
    0,
  );
  const freeDelivery = subtotal >= 4000;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [...quantities.entries()].map(([id, quantity]) => {
        const product = products[id];
        return {
          price_data: {
            currency: "usd",
            product_data: { name: `${product.name} — ${product.pack}` },
            unit_amount: product.unitAmount,
          },
          quantity,
        };
      }),
      shipping_address_collection: { allowed_countries: ["US"] },
      shipping_options: [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            fixed_amount: { amount: freeDelivery ? 0 : 500, currency: "usd" },
            display_name: freeDelivery ? "Free delivery" : "Standard delivery",
          },
        },
      ],
      success_url: `${siteUrl.origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl.origin}/?checkout=cancelled`,
    });

    if (!session.url) {
      console.error("Stripe created a checkout session without a hosted URL.");
      return response.status(502).json({ error: "Unable to start checkout. Please try again." });
    }
    return response.json({ url: session.url });
  } catch (error) {
    console.error("Stripe Checkout session creation failed:", error.message);
    return response.status(502).json({ error: "Unable to start checkout. Please try again." });
  }
});

app.get("/api/checkout-session", async (request, response) => {
  const sessionId = request.query.session_id;
  if (typeof sessionId !== "string" || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    return response.status(400).json({ error: "Invalid checkout session." });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return response.json({
      status: session.status,
      paymentStatus: session.payment_status,
    });
  } catch (error) {
    console.error("Stripe Checkout session lookup failed:", error.message);
    return response.status(502).json({ error: "Unable to verify this payment yet." });
  }
});

app.use((error, request, response, next) => {
  if (error instanceof SyntaxError && "body" in error) {
    return response.status(400).json({ error: "Invalid JSON request." });
  }
  console.error("Request processing failed:", error.message);
  return response.status(500).json({ error: "Something went wrong. Please try again." });
});

app.listen(port, () => {
  console.log(`Orchard & Co. is running at ${siteUrl.origin}`);
});
