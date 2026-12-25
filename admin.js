const loginSection = document.getElementById("loginSection");
const dashboard = document.getElementById("dashboard");
const logoutButton = document.getElementById("logoutButton");

let currentAdmin = null;

const safe = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;"
})[c]);

const money = value => new Intl.NumberFormat("uk-UA", {
  style: "currency",
  currency: "UAH",
  maximumFractionDigits: 0
}).format(value);

function message(id, text) {
  document.getElementById(id).textContent = text;
}

async function checkAdmin() {
  const { data: { user }, error } = await db.auth.getUser();

  if (error || !user) {
    showLogin();
    return;
  }

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profileError || profile?.role !== "admin") {
    await db.auth.signOut();
    showLogin();
    message("loginMessage", "У цього акаунта немає прав адміністратора.");
    return;
  }

  currentAdmin = user;
  showDashboard();
}

function showLogin() {
  loginSection.classList.remove("admin-hidden");
  dashboard.classList.add("admin-hidden");
  logoutButton.classList.add("admin-hidden");
}

function showDashboard() {
  loginSection.classList.add("admin-hidden");
  dashboard.classList.remove("admin-hidden");
  logoutButton.classList.remove("admin-hidden");

  loadAdminProducts();
  loadAdminOrders();
}

document.getElementById("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = new FormData(event.target);

  message("loginMessage", "Перевірка даних...");

  const { error } = await db.auth.signInWithPassword({
    email: form.get("email"),
    password: form.get("password")
  });

  if (error) {
    message("loginMessage", "Помилка входу. Перевір email і пароль.");
    return;
  }

  await checkAdmin();
});

logoutButton.addEventListener("click", async () => {
  await db.auth.signOut();
  currentAdmin = null;
  showLogin();
});

async function loadAdminProducts() {
  const tbody = document.getElementById("adminProducts");

  const { data, error } = await db
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    tbody.innerHTML = "<tr><td colspan='4'>Помилка завантаження.</td></tr>";
    return;
  }

  tbody.innerHTML = (data || []).map(p => `
    <tr>
      <td>${safe(p.name)}</td>
      <td>${money(p.price)}</td>
      <td>${p.is_active ? "Активний" : "Прихований"}</td>
      <td>
        <button data-edit="${safe(p.id)}">Ціна</button>
        <button data-toggle="${safe(p.id)}" data-active="${p.is_active}">
          ${p.is_active ? "Приховати" : "Показати"}
        </button>
        <button data-delete="${safe(p.id)}">Видалити</button>
      </td>
    </tr>
  `).join("");
}

document.getElementById("adminProducts").addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button) return;

  if (button.dataset.edit) {
    const newPrice = prompt("Введи нову ціну товару:");

    if (newPrice === null) return;

    const price = Number(newPrice);

    if (!Number.isFinite(price) || price <= 0) {
      alert("Некоректна ціна.");
      return;
    }

    const { error } = await db
      .from("products")
      .update({ price })
      .eq("id", button.dataset.edit);

    if (error) {
      alert("Не вдалося змінити ціну.");
    } else {
      await loadAdminProducts();
    }
  }

  if (button.dataset.toggle) {
    const active = button.dataset.active === "true";

    const { error } = await db
      .from("products")
      .update({ is_active: !active })
      .eq("id", button.dataset.toggle);

    if (error) {
      alert("Помилка зміни статусу.");
    } else {
      await loadAdminProducts();
    }
  }

  if (button.dataset.delete) {
    if (!confirm("Точно видалити цей товар?")) return;

    const { error } = await db
      .from("products")
      .delete()
      .eq("id", button.dataset.delete);

    if (error) {
      alert("Не вдалося видалити товар.");
    } else {
      await loadAdminProducts();
    }
  }
});

document.getElementById("productForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = new FormData(event.target);
  const price = Number(form.get("price"));
  const imageURL = String(form.get("image_url")).trim();

  if (!Number.isFinite(price) || price <= 0) {
    message("productMessage", "Перевір ціну.");
    return;
  }

  try {
    const url = new URL(imageURL);

    if (url.protocol !== "https:") {
      throw new Error("Фото має використовувати HTTPS.");
    }
  } catch {
    message("productMessage", "Введи коректне HTTPS-посилання на фото.");
    return;
  }

  const product = {
    name: String(form.get("name")).trim(),
    price,
    category: form.get("category"),
    image_url: imageURL,
    description: String(form.get("description") || "").trim(),
    is_active: true
  };

  const { error } = await db
    .from("products")
    .insert(product);

  if (error) {
    message("productMessage", "Помилка: " + error.message);
    return;
  }

  event.target.reset();
  message("productMessage", "Товар успішно доданий!");
  await loadAdminProducts();
});

async function loadAdminOrders() {
  const tbody = document.getElementById("adminOrders");

  const { data, error } = await db
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    tbody.innerHTML = "<tr><td colspan='6'>Помилка завантаження.</td></tr>";
    return;
  }

  tbody.innerHTML = (data || []).map(order => {
    const items = Array.isArray(order.items)
      ? order.items.map(item =>
          `${safe(item.name)} × ${Number(item.quantity)}`
        ).join("<br>")
      : "";

    return `
      <tr>
        <td>${safe(order.id.slice(0, 8))}</td>
        <td>
          ${safe(order.customer_name)}<br>
          ${safe(order.phone)}<br>
          ${safe(order.city)}<br>
          ${safe(order.warehouse)}
        </td>
        <td>${items}</td>
        <td>${money(order.total)}</td>
        <td>
          <select data-status="${safe(order.id)}">
            ${[
              ["pending", "Нове"],
              ["confirmed", "Підтверджено"],
              ["shipped", "Відправлено"],
              ["completed", "Виконано"],
              ["cancelled", "Скасовано"]
            ].map(([value, label]) => `
              <option value="${value}"
                ${order.status === value ? "selected" : ""}>
                ${label}
              </option>
            `).join("")}
          </select>
        </td>
        <td>${new Date(order.created_at).toLocaleString("uk-UA")}</td>
      </tr>
    `;
  }).join("");
}

document.getElementById("adminOrders").addEventListener("change", async event => {
  const id = event.target.dataset.status;
  if (!id) return;

  const { error } = await db
    .from("orders")
    .update({ status: event.target.value })
    .eq("id", id);

  if (error) {
    alert("Не вдалося змінити статус.");
    await loadAdminOrders();
  }
});

checkAdmin();
