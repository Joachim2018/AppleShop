const products = {
  crimson: { name: "Crimson Kiss", pack: "4 pack", price: 8, note: "Sweet · Juicy · A little flirty", emoji: "🍎" },
  golden: { name: "Golden Hour", pack: "4 pack", price: 9, note: "Honeyed · Crisp · Golden glow", emoji: "🍏" },
  orchard: { name: "Orchard Mix", pack: "6 pack", price: 12, note: "A little of everything, all lovely", emoji: "🍎" },
};

const cartStorageKey = "orchard-cart";

function restoreCart() {
  try {
    const savedItems = JSON.parse(sessionStorage.getItem(cartStorageKey) || "[]");
    if (!Array.isArray(savedItems)) throw new Error("Saved bag is not a list.");
    return new Map(
      savedItems.filter(
        ([id, item]) =>
          Object.hasOwn(products, id) &&
          Number.isInteger(item?.quantity) &&
          item.quantity > 0 &&
          item.quantity <= 20,
      ),
    );
  } catch (error) {
    console.error("Unable to restore the saved bag:", error.message);
    return new Map();
  }
}

const cart = restoreCart();
const cartCount = document.querySelector(".cart-count");
const drawerCount = document.querySelector(".drawer-count");
const cartItems = document.querySelector(".cart-items");
const cartEmpty = document.querySelector(".cart-empty");
const drawerFooter = document.querySelector(".drawer-footer");
const cartDrawer = document.querySelector(".cart-drawer");
const backdrop = document.querySelector(".drawer-backdrop");
const toast = document.querySelector(".toast");
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

function renderCart() {
  const quantity = [...cart.values()].reduce((total, item) => total + item.quantity, 0);
  const subtotal = [...cart.entries()].reduce(
    (total, [id, item]) => total + products[id].price * item.quantity,
    0,
  );

  cartCount.textContent = String(quantity);
  drawerCount.textContent = `(${quantity})`;
  cartEmpty.hidden = quantity > 0;
  drawerFooter.hidden = quantity === 0;
  cartItems.replaceChildren();
  try {
    sessionStorage.setItem(cartStorageKey, JSON.stringify([...cart]));
  } catch (error) {
    console.error("Unable to save the bag in this browser:", error.message);
  }

  for (const [id, item] of cart) {
    const product = products[id];
    const row = document.createElement("article");
    row.className = "cart-item";
    row.innerHTML = `
      <span class="cart-thumb" aria-hidden="true">${product.emoji}</span>
      <div>
        <h3>${product.name}</h3>
        <p>${product.pack} · $${product.price} each</p>
        <div class="quantity-control" aria-label="${product.name} quantity">
          <button type="button" data-action="decrease" data-product="${id}" aria-label="Remove one ${product.name}">−</button>
          <span>${item.quantity}</span>
          <button type="button" data-action="increase" data-product="${id}" aria-label="Add one ${product.name}">+</button>
        </div>
      </div>
      <span class="cart-item-price">$${product.price * item.quantity}</span>
    `;
    cartItems.append(row);
  }

  document.querySelector(".cart-subtotal").textContent = `$${subtotal}`;
  const shippingNote = document.querySelector(".shipping-note");
  shippingNote.textContent =
    subtotal >= 40
      ? "Lovely — your order qualifies for free delivery."
      : `Add $${40 - subtotal} more for free delivery.`;
}

async function readApiResponse(response, endpoint) {
  const body = await response.text();
  if (!body.trim()) {
    throw new Error(
      `${endpoint} returned an empty response (HTTP ${response.status}). The Stripe API server must be running; GitHub Pages cannot run this backend.`,
    );
  }

  let result;
  try {
    result = JSON.parse(body);
  } catch {
    throw new Error(
      `${endpoint} returned an unexpected response (HTTP ${response.status}). Make sure the Node server is running and the site is using that server.`,
    );
  }
  if (!response.ok) {
    throw new Error(result.error || `${endpoint} failed (HTTP ${response.status}).`);
  }
  return result;
}

function openCart() {
  backdrop.hidden = false;
  requestAnimationFrame(() => {
    backdrop.classList.add("is-open");
    cartDrawer.classList.add("is-open");
  });
  cartDrawer.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");
  document.querySelector(".drawer-close").focus();
}

function closeCart() {
  backdrop.classList.remove("is-open");
  cartDrawer.classList.remove("is-open");
  cartDrawer.setAttribute("aria-hidden", "true");
  document.body.classList.remove("no-scroll");
  window.setTimeout(() => {
    if (!cartDrawer.classList.contains("is-open")) backdrop.hidden = true;
  }, 300);
  document.querySelector(".cart-button").focus();
}

async function startCheckout() {
  const button = document.querySelector(".checkout-button");
  button.disabled = true;
  button.textContent = "Connecting to Stripe…";

  try {
    const response = await fetch("/api/create-checkout-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [...cart.entries()].map(([id, item]) => ({ id, quantity: item.quantity })),
      }),
    });
    const result = await readApiResponse(response, "Checkout API");

    const checkoutUrl = new URL(result.url);
    if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.stripe.com") {
      throw new Error("Stripe returned an unexpected checkout address.");
    }
    window.location.assign(checkoutUrl.href);
  } catch (error) {
    console.error("Checkout could not be started:", error.message);
    showToast(error instanceof Error ? error.message : "Unable to start checkout. Please try again.");
  } finally {
    button.disabled = false;
    button.textContent = "Checkout";
  }
}

async function handleCheckoutReturn() {
  const url = new URL(window.location.href);
  const checkoutState = url.searchParams.get("checkout");
  if (checkoutState === "cancelled") {
    window.history.replaceState({}, "", url.pathname);
    showToast("Checkout cancelled. Your bag is still here.");
    return;
  }
  if (checkoutState !== "success") return;

  const sessionId = url.searchParams.get("session_id");
  window.history.replaceState({}, "", url.pathname);
  if (!sessionId) {
    showToast("We couldn't verify the payment yet.");
    return;
  }

  try {
    const response = await fetch(
      `/api/checkout-session?session_id=${encodeURIComponent(sessionId)}`,
    );
    const result = await readApiResponse(response, "Payment verification API");

    if (result.status === "complete" && result.paymentStatus === "paid") {
      cart.clear();
      renderCart();
      showToast("Payment received — thank you!");
    } else {
      showToast("Your payment is still processing.");
    }
  } catch (error) {
    console.error("Payment confirmation could not be checked:", error.message);
    showToast("Payment submitted. We couldn't confirm it just yet.");
  }
}

document.querySelectorAll(".add-button").forEach((button) => {
  button.addEventListener("click", () => {
    const id = button.dataset.product;
    const item = cart.get(id);
    cart.set(id, { quantity: (item?.quantity ?? 0) + 1 });
    renderCart();
    showToast(`${products[id].name} added to your bag`);
  });
});

cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const { product: id, action } = button.dataset;
  const quantity = cart.get(id)?.quantity ?? 0;
  if (action === "increase") cart.set(id, { quantity: quantity + 1 });
  if (action === "decrease" && quantity <= 1) cart.delete(id);
  else if (action === "decrease") cart.set(id, { quantity: quantity - 1 });
  renderCart();
});

document.querySelector(".cart-button").addEventListener("click", openCart);
document.querySelector(".drawer-close").addEventListener("click", closeCart);
backdrop.addEventListener("click", closeCart);
document.querySelector(".continue-shopping").addEventListener("click", closeCart);
document.querySelector(".checkout-button").addEventListener("click", startCheckout);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && cartDrawer.classList.contains("is-open")) closeCart();
});

const menuToggle = document.querySelector(".menu-toggle");
const mainNav = document.querySelector(".main-nav");
menuToggle.addEventListener("click", () => {
  const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Open menu" : "Close menu");
  mainNav.classList.toggle("is-open", !isOpen);
});
mainNav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    mainNav.classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open menu");
  });
});

renderCart();
handleCheckoutReturn();

const textToAnimate = document.querySelectorAll("[data-animate]");
if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const animateText = (element) => {
    const delay = Number(element.dataset.animateDelay);
    if (Number.isFinite(delay) && delay > 0) element.style.animationDelay = `${delay}ms`;
    element.classList.add("animate__animated", "animate__fadeInUp");
  };

  if ("IntersectionObserver" in window) {
    const textObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          animateText(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.15 },
    );
    textToAnimate.forEach((element) => textObserver.observe(element));
  } else {
    textToAnimate.forEach(animateText);
  }
}