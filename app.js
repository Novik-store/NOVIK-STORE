const $ = (id) => document.getElementById(id);

let products = [];
let cart = JSON.parse(localStorage.getItem("novik_cart") || "[]");

let currentUser = null;
let currentRole = null;
let authMode = "login";

// ==============================
// GENERAL FUNCTIONS
// ==============================

const formatPrice = (price) =>
  new Intl.NumberFormat("uk-UA", {
    style: "currency",
    currency: "UAH",
    maximumFractionDigits: 0
  }).format(price);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  setTimeout(() => toast.classList.remove("show"), 3500);
}

// ==============================
// AUTHENTICATION
// ==============================

function openAuth() {
  $("authModal").classList.add("active");
  document.body.classList.add("locked");
  updateAuthInterface();
}

function closeAuth() {
  $("authModal").classList.remove("active");
  document.body.classList.remove("locked");
}

function setAuthMode(mode) {
  authMode = mode;

  $("loginTab").classList.toggle("active", mode === "login");
  $("registerTab").classList.toggle("active", mode === "register");

  $("authTitle").innerHTML = mode === "login"
    ? 'ВХІД <span>В АКАУНТ</span>'
    : 'СТВОРЕННЯ <span>АКАУНТА</span>';

  $("authNameLabel").hidden = mode !== "register";
  $("authName").required = mode === "register";

  $("authPassword").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  $("authSubmit").textContent =
    mode === "login" ? "УВІЙТИ" : "ЗАРЕЄСТРУВАТИСЯ";

  $("authMessage").textContent = "";
}

function updateAuthInterface() {
  const loggedIn = Boolean(currentUser);

  $("authButton").textContent = loggedIn
    ? "МІЙ АКАУНТ"
    : "УВІЙТИ";

  $("authForm").hidden = loggedIn;
  $("accountInfo").hidden = !loggedIn;

  $("loginTab").hidden = loggedIn;
  $("registerTab").hidden = loggedIn;

  $("adminLink").hidden = currentRole !== "admin";

  if (loggedIn) {
    $("accountEmail").textContent =
      "Ви увійшли як: " + currentUser.email;
  } else {
    setAuthMode("login");
  }
}

async function refreshAuthState() {
  try {
    const { data, error } = await db.auth.getUser();

    if (error) throw error;

    currentUser = data.user || null;
    currentRole = null;

    if (currentUser) {
      const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("role")
        .eq("id", currentUser.id)
        .maybeSingle();

      if (profileError) {
        console.error("Profile error:", profileError);
      } else {
        currentRole = profile?.role || "user";
      }
    }

    updateAuthInterface();

  } catch (error) {
    console.error("Auth state error:", error);
    currentUser = null;
    currentRole = null;
    updateAuthInterface();
  }
}

async function submitAuth(event) {
  event.preventDefault();

  const button = $("authSubmit");
  const message = $("authMessage");

  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  const name = $("authName").value.trim();

  button.disabled = true;
  message.textContent = "Зачекай, виконується перевірка...";

  try {
    if (authMode === "register") {
      if (!name || name.length > 100) {
        throw new Error("Введи коректне ім'я.");
      }

      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: name
          }
        }
      });

      if (error) throw error;

      if (data.session) {
        await refreshAuthState();
        message.textContent = "Акаунт успішно створено!";
        showToast("Реєстрація успішна!");
      } else {
        message.textContent =
          "Реєстрація створена. Перевір пошту та підтверди email, якщо це вимагає Supabase.";
      }

    } else {
      const { error } = await db.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;

      await refreshAuthState();

      closeAuth();
      showToast(
        currentRole === "admin"
          ? "Вітаємо, адміністраторе!"
          : "Вхід успішний!"
      );
    }

  } catch (error) {
    console.error("Authentication error:", error);
    message.textContent =
      error.message || "Не вдалося виконати операцію.";

  } finally {
    button.disabled = false;
  }
}

async function logout() {
  try {
    const { error } = await db.auth.signOut();

    if (error) throw error;

    currentUser = null;
    currentRole = null;

    updateAuthInterface();
    closeAuth();

    showToast("Ви вийшли з акаунта.");

  } catch (error) {
    console.error(error);
    showToast("Не вдалося вийти з акаунта.");
  }
}

// ==============================
// CART
// ==============================

function saveCart() {
  localStorage.setItem("novik_cart", JSON.stringify(cart));
  renderCart();
}

async function loadProducts() {
  const grid = $("productGrid");

  try {
    const { data, error } = await db
      .from("products")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false });

    if (error) throw error;

    products = data || [];
    renderProducts();

  } catch (error) {
    console.error(error);

    grid.innerHTML = `
      <div class="empty-message">
        Не вдалося завантажити каталог.
        Спробуй оновити сторінку пізніше.
      </div>`;
  }
}

function renderProducts() {
  const grid = $("productGrid");
  const search = $("searchInput").value.toLowerCase().trim();
  const category = $("categoryFilter").value;
  const sort = $("sortFilter").value;

  let filtered = products.filter(product => {
    const matchesSearch =
      product.name.toLowerCase().includes(search) ||
      (product.description || "").toLowerCase().includes(search);

    const matchesCategory =
      category === "all" || product.category === category;

    return matchesSearch && matchesCategory;
  });

  if (sort === "cheap") {
    filtered.sort((a, b) => Number(a.price) - Number(b.price));
  }

  if (sort === "expensive") {
    filtered.sort((a, b) => Number(b.price) - Number(a.price));
  }

  if (!filtered.length) {
    grid.innerHTML = `
      <div class="empty-message">
        Товарів не знайдено.
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map(product => `
    <article class="product-card">
      <div class="product-image">
        <img
          src="${escapeHTML(product.image_url || "")}"
          alt="${escapeHTML(product.name)}"
          loading="lazy"
          onerror="this.style.opacity='0'"
        >
      </div>

      <div class="product-info">
        <span class="product-category">
          ${escapeHTML({
            men: "Чоловічі",
            women: "Жіночі",
            unisex: "Унісекс"
          }[product.category] || "Аромати")}
        </span>

        <h3>${escapeHTML(product.name)}</h3>

        <p class="product-description">
          ${escapeHTML(product.description || "")}
        </p>

        <div class="product-bottom">
          <span class="product-price">
            ${formatPrice(Number(product.price))}
          </span>

          <button
            class="add-button"
            data-add="${escapeHTML(product.id)}"
          >
            ДО КОШИКА +
          </button>
        </div>
      </div>
    </article>
  `).join("");
}

function addToCart(id) {
  const product = products.find(p => p.id === id);
  if (!product) return;

  const existing = cart.find(item => item.id === id);

  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      id: product.id,
      name: product.name,
      price: Number(product.price),
      image_url: product.image_url,
      quantity: 1
    });
  }

  saveCart();
  showToast("Товар додано до кошика!");
}

function changeQuantity(id, amount) {
  const item = cart.find(p => p.id === id);
  if (!item) return;

  item.quantity += amount;

  if (item.quantity <= 0) {
    cart = cart.filter(p => p.id !== id);
  }

  saveCart();
}

function removeFromCart(id) {
  cart = cart.filter(item => item.id !== id);
  saveCart();
}

function cartTotal() {
  return cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );
}

function renderCart() {
  $("cartCount").textContent = cart.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  $("cartTotal").textContent = formatPrice(cartTotal());
  $("checkoutTotal").textContent = formatPrice(cartTotal());

  if (!cart.length) {
    $("cartItems").innerHTML =
      '<p class="empty-message">Твій кошик поки порожній.</p>';
    return;
  }

  $("cartItems").innerHTML = cart.map(item => `
    <div class="cart-item">
      <img
        src="${escapeHTML(item.image_url || "")}"
        alt="${escapeHTML(item.name)}"
      >

      <div class="cart-item-info">
        <h4>${escapeHTML(item.name)}</h4>
        <p>${formatPrice(item.price)}</p>

        <div class="quantity-controls">
          <button data-minus="${escapeHTML(item.id)}">−</button>
          <span>${item.quantity}</span>
          <button data-plus="${escapeHTML(item.id)}">+</button>
          <button class="remove-item"
                  data-remove="${escapeHTML(item.id)}">
            Видалити
          </button>
        </div>
      </div>
    </div>
  `).join("");
}

function openCart() {
  $("cartDrawer").classList.add("active");
  $("cartOverlay").classList.add("active");
  document.body.classList.add("locked");
}

function closeCart() {
  $("cartDrawer").classList.remove("active");
  $("cartOverlay").classList.remove("active");
  document.body.classList.remove("locked");
}

function openCheckout() {
  if (!cart.length) {
    showToast("Спочатку додай товар у кошик.");
    return;
  }

  closeCart();
  $("checkoutModal").classList.add("active");
  document.body.classList.add("locked");
}

function closeCheckout() {
  $("checkoutModal").classList.remove("active");
  document.body.classList.remove("locked");
}

// ==============================
// ORDER EMAIL
// ==============================

function createOrderEmail(order, orderItems, orderNumber) {
  const itemsText = orderItems.map((item, index) => {
    return `${index + 1}. ${item.name}
   Кількість: ${item.quantity}
   Ціна за одиницю: ${formatPrice(item.price)}
   Сума: ${formatPrice(item.price * item.quantity)}`;
  }).join("\n\n");

  const subject = `Нове замовлення NØVIK STORE ${orderNumber}`;

  const body = `НОВЕ ЗАМОВЛЕННЯ — NØVIK STORE

Номер замовлення: ${orderNumber}

ДАНІ ПОКУПЦЯ:
Ім'я та прізвище: ${order.customer_name}
Телефон: ${order.phone}
Місто: ${order.city}
Адреса / відділення доставки: ${order.warehouse}

ТОВАРИ:
${itemsText}

ЗАГАЛЬНА СУМА: ${formatPrice(order.total)}

КОМЕНТАР ДО ЗАМОВЛЕННЯ:
${order.comment || "Не вказано"}

--------------------------------
NØVIK STORE`;

  return `mailto:samp111517@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ==============================
// CHECKOUT
// ==============================

async function submitOrder(event) {
  event.preventDefault();

  if (!cart.length) {
    showToast("Кошик порожній.");
    return;
  }

  const button = $("submitOrder");
  button.disabled = true;
  button.textContent = "ОБРОБКА...";

  try {
    // Отримуємо актуальні дані товарів із Supabase.

    const { data: currentProducts, error: productError } = await db
      .from("products")
      .select("id, name, price, is_active")
      .in("id", cart.map(item => item.id));

    if (productError) throw productError;

    if (!currentProducts || currentProducts.length !== cart.length) {
      throw new Error("Деякі товари більше недоступні.");
    }

    const orderItems = cart.map(item => {
      const current = currentProducts.find(p => p.id === item.id);

      if (!current || !current.is_active) {
        throw new Error("Один із товарів більше недоступний.");
      }

      if (
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 20
      ) {
        throw new Error("Некоректна кількість товару.");
      }

      return {
        product_id: current.id,
        name: current.name,
        price: Number(current.price),
        quantity: item.quantity
      };
    });

    const total = orderItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );

    const formData = new FormData(event.target);

    const order = {
      customer_name: String(formData.get("name") || "").trim(),
      phone: String(formData.get("phone") || "").trim(),
      city: String(formData.get("city") || "").trim(),
      warehouse: String(formData.get("warehouse") || "").trim(),
      comment: String(formData.get("comment") || "").trim(),
      items: orderItems,
      total: total
    };

    if (
      !order.customer_name ||
      !order.phone ||
      !order.city ||
      !order.warehouse ||
      order.customer_name.length > 100 ||
      order.phone.length > 25 ||
      order.city.length > 100 ||
      order.warehouse.length > 150 ||
      order.comment.length > 500
    ) {
      throw new Error("Перевір правильність заповнення форми.");
    }

    // Генеруємо номер замовлення.

    const orderNumber =
      "NV-" + Date.now().toString().slice(-8);

    // Зберігаємо замовлення в Supabase.

    const { error } = await db
      .from("orders")
      .insert(order);

    if (error) throw error;

    // Формуємо лист для менеджера.

    const emailLink = createOrderEmail(
      order,
      orderItems,
      orderNumber
    );

    // Очищаємо кошик після успішного збереження.

    cart = [];
    saveCart();

    event.target.reset();
    closeCheckout();

    // Показуємо повідомлення покупцю.

    showToast(
      "Дякуємо за замовлення! З вами скоро зв'яжеться менеджер."
    );

    // Відкриваємо поштову програму покупця.

    setTimeout(() => {
      window.location.href = emailLink;
    }, 700);

  } catch (error) {
    console.error("Order error:", error);

    showToast(
      error.message || "Помилка оформлення замовлення."
    );

  } finally {
    button.disabled = false;
    button.textContent = "ПІДТВЕРДИТИ ЗАМОВЛЕННЯ";
  }
}

// ==============================
// EVENT LISTENERS
// ==============================

// Authentication

$("authButton").addEventListener("click", openAuth);
$("closeAuth").addEventListener("click", closeAuth);

$("authModal").addEventListener("click", event => {
  if (event.target === $("authModal")) {
    closeAuth();
  }
});

$("loginTab").addEventListener("click", () => {
  setAuthMode("login");
});

$("registerTab").addEventListener("click", () => {
  setAuthMode("register");
});

$("authForm").addEventListener("submit", submitAuth);
$("logoutButton").addEventListener("click", logout);

// Supabase auth state

db.auth.onAuthStateChange(() => {
  setTimeout(() => {
    refreshAuthState();
  }, 0);
});

// Products

$("productGrid").addEventListener("click", event => {
  const button = event.target.closest("[data-add]");
  if (button) addToCart(button.dataset.add);
});

$("searchInput").addEventListener("input", renderProducts);
$("categoryFilter").addEventListener("change", renderProducts);
$("sortFilter").addEventListener("change", renderProducts);

// Cart

$("cartItems").addEventListener("click", event => {
  const target = event.target;

  if (target.dataset.plus) {
    changeQuantity(target.dataset.plus, 1);
  }

  if (target.dataset.minus) {
    changeQuantity(target.dataset.minus, -1);
  }

  if (target.dataset.remove) {
    removeFromCart(target.dataset.remove);
  }
});

$("openCart").addEventListener("click", openCart);
$("closeCart").addEventListener("click", closeCart);
$("cartOverlay").addEventListener("click", closeCart);

// Checkout

$("checkoutButton").addEventListener("click", openCheckout);
$("closeCheckout").addEventListener("click", closeCheckout);

$("checkoutModal").addEventListener("click", event => {
  if (event.target === $("checkoutModal")) {
    closeCheckout();
  }
});

$("checkoutForm").addEventListener("submit", submitOrder);

// Mobile menu

$("menuButton").addEventListener("click", () => {
  document.querySelector(".navigation").classList.toggle("open");
});

document.querySelectorAll(".navigation a").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelector(".navigation").classList.remove("open");
  });
});

// ==============================
// INITIALIZATION
// ==============================

renderCart();
loadProducts();
refreshAuthState();
