const $ = (id) => document.getElementById(id);

let products = [];
let cart = JSON.parse(localStorage.getItem("novik_cart") || "[]");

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
  toast.textContent = message;
  toast.classList.add("show");

  setTimeout(() => toast.classList.remove("show"), 2800);
}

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
      <img src="${escapeHTML(item.image_url || "")}"
           alt="${escapeHTML(item.name)}">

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
    // Перевіряємо актуальні ціни з бази,
    // а не довіряємо цінам із браузера.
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

      if (!Number.isInteger(item.quantity) ||
          item.quantity < 1 || item.quantity > 20) {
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

    const form = event.target;
    const formData = new FormData(form);

    const order = {
      customer_name: String(formData.get("name")).trim(),
      phone: String(formData.get("phone")).trim(),
      city: String(formData.get("city")).trim(),
      warehouse: String(formData.get("warehouse")).trim(),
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

    const { error } = await db
      .from("orders")
      .insert(order);

    if (error) throw error;

    cart = [];
    saveCart();
    form.reset();
    closeCheckout();

    showToast("Замовлення успішно оформлено!");

  } catch (error) {
    console.error(error);
    showToast(error.message || "Помилка оформлення замовлення.");
  } finally {
    button.disabled = false;
    button.textContent = "ПІДТВЕРДИТИ ЗАМОВЛЕННЯ";
  }
}

// Event listeners

$("productGrid").addEventListener("click", event => {
  const button = event.target.closest("[data-add]");
  if (button) addToCart(button.dataset.add);
});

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

$("searchInput").addEventListener("input", renderProducts);
$("categoryFilter").addEventListener("change", renderProducts);
$("sortFilter").addEventListener("change", renderProducts);

$("openCart").addEventListener("click", openCart);
$("closeCart").addEventListener("click", closeCart);
$("cartOverlay").addEventListener("click", closeCart);

$("checkoutButton").addEventListener("click", openCheckout);
$("closeCheckout").addEventListener("click", closeCheckout);

$("checkoutModal").addEventListener("click", event => {
  if (event.target === $("checkoutModal")) closeCheckout();
});

$("checkoutForm").addEventListener("submit", submitOrder);

$("menuButton").addEventListener("click", () => {
  document.querySelector(".navigation").classList.toggle("open");
});

document.querySelectorAll(".navigation a").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelector(".navigation").classList.remove("open");
  });
});

// Initial load

renderCart();
loadProducts();
