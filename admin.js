const $ = id => document.getElementById(id);

const loginSection = $("loginSection");
const dashboard = $("dashboard");
const logoutButton = $("logoutButton");

let currentAdmin = null;
let adminProducts = [];
let editingProductId = null;
let selectedFiles = [];
let existingImages = [];

const BUCKET = "product-images";
const MAX_FILES = 5;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({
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
}).format(Number(value) || 0);

function message(id, text) {
  $(id).textContent = text;
}

function getProductImages(product) {
  const images = Array.isArray(product.image_urls)
    ? product.image_urls.filter(Boolean)
    : [];

  if (product.image_url && !images.includes(product.image_url)) {
    images.unshift(product.image_url);
  }

  return [...new Set(images)];
}

// ==============================
// AUTHENTICATION
// ==============================

async function checkAdmin() {
  try {
    const { data: { user }, error } = await db.auth.getUser();

    if (error || !user) {
      showLogin();
      return;
    }

    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || profile?.role !== "admin") {
      await db.auth.signOut();
      showLogin();
      message("loginMessage", "У цього акаунта немає прав адміністратора.");
      return;
    }

    currentAdmin = user;
    showDashboard();

  } catch (error) {
    console.error(error);
    showLogin();
    message("loginMessage", "Помилка підключення до Supabase.");
  }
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

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = new FormData(event.target);
  message("loginMessage", "Перевірка даних...");

  const { error } = await db.auth.signInWithPassword({
    email: String(form.get("email")).trim(),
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

// ==============================
// IMAGE PREVIEW
// ==============================

function renderImagePreview() {
  const container = $("imagePreview");

  container.innerHTML = selectedFiles.map((file, index) => `
    <div class="admin-preview-item">
      <img src="${URL.createObjectURL(file)}" alt="Фото ${index + 1}">
      <button type="button" data-remove-file="${index}">×</button>
    </div>
  `).join("");

  existingImages.forEach((url, index) => {
    container.insertAdjacentHTML("beforeend", `
      <div class="admin-preview-item">
        <img src="${safe(url)}" alt="Збережене фото">
        <button type="button" data-remove-existing="${index}">×</button>
      </div>
    `);
  });
}

$("productImages").addEventListener("change", event => {
  const files = Array.from(event.target.files || []);

  if (files.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
    message("productMessage", "Дозволені тільки JPG, PNG та WEBP.");
    event.target.value = "";
    return;
  }

  if (files.some(file => file.size > MAX_FILE_SIZE)) {
    message("productMessage", "Розмір одного фото не може перевищувати 5 МБ.");
    event.target.value = "";
    return;
  }

  if (selectedFiles.length + existingImages.length + files.length > MAX_FILES) {
    message("productMessage", "Можна додати максимум 5 фотографій.");
    event.target.value = "";
    return;
  }

  selectedFiles = [...selectedFiles, ...files];
  event.target.value = "";

  renderImagePreview();
  message("productMessage", "");
});

$("imagePreview").addEventListener("click", event => {
  const removeFile = event.target.dataset.removeFile;
  const removeExisting = event.target.dataset.removeExisting;

  if (removeFile !== undefined) {
    selectedFiles.splice(Number(removeFile), 1);
    renderImagePreview();
  }

  if (removeExisting !== undefined) {
    existingImages.splice(Number(removeExisting), 1);
    renderImagePreview();
  }
});

// ==============================
// UPLOAD IMAGES
// ==============================

async function uploadProductImages(files) {
  const urls = [];

  for (const file of files) {
    const extension = file.name.split(".").pop().toLowerCase();
    const fileName =
      `${currentAdmin.id}/${Date.now()}-${crypto.randomUUID()}.${extension}`;

    const { error } = await db.storage
      .from(BUCKET)
      .upload(fileName, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type
      });

    if (error) throw error;

    const { data } = db.storage
      .from(BUCKET)
      .getPublicUrl(fileName);

    urls.push(data.publicUrl);
  }

  return urls;
}

async function deleteStorageImages(urls) {
  const paths = urls.map(url => {
    const marker = `/${BUCKET}/`;
    const index = url.indexOf(marker);

    return index >= 0
      ? decodeURIComponent(url.slice(index + marker.length).split("?")[0])
      : null;
  }).filter(Boolean);

  if (!paths.length) return;

  const { error } = await db.storage
    .from(BUCKET)
    .remove(paths);

  if (error) {
    console.error("Image cleanup error:", error);
  }
}

// ==============================
// PRODUCTS
// ==============================

async function loadAdminProducts() {
  const tbody = $("adminProducts");

  tbody.innerHTML = `
    <tr><td colspan="6">Завантаження товарів...</td></tr>
  `;

  const { data, error } = await db
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    tbody.innerHTML = `
      <tr><td colspan="6">Помилка завантаження товарів.</td></tr>
    `;
    return;
  }

  adminProducts = data || [];

  if (!adminProducts.length) {
    tbody.innerHTML = `
      <tr><td colspan="6">Товарів поки немає.</td></tr>
    `;
    return;
  }

  tbody.innerHTML = adminProducts.map(product => {
    const image = product.image_url || "";
    const price = product.sale_price
      ? `${money(product.sale_price)} <del>${money(product.price)}</del>`
      : money(product.price);

    return `
      <tr>
        <td>
          <img
            class="admin-product-image"
            src="${safe(image)}"
            alt="${safe(product.name)}"
          >
        </td>

        <td>
          <strong>${safe(product.name)}</strong>
          <br>
          <small>${safe(product.brand || "")}</small>
        </td>

        <td>${price}</td>

        <td>${Number(product.stock ?? 0)}</td>

        <td>${product.is_active ? "Активний" : "Прихований"}</td>

        <td class="admin-actions">
          <button data-edit="${safe(product.id)}">Редагувати</button>

          <button
            data-toggle="${safe(product.id)}"
            data-active="${product.is_active}"
          >
            ${product.is_active ? "Приховати" : "Показати"}
          </button>

          <button data-delete="${safe(product.id)}">Видалити</button>
        </td>
      </tr>
    `;
  }).join("");
}

function resetProductForm() {
  $("productForm").reset();

  editingProductId = null;
  selectedFiles = [];
  existingImages = [];

  $("productFormTitle").textContent = "ДОДАТИ НОВИЙ ТОВАР";
  $("saveProductButton").textContent = "ДОДАТИ ТОВАР";
  $("cancelEdit").classList.add("admin-hidden");

  $("imagePreview").innerHTML = "";
  $("productImages").value = "";
}

function editProduct(product) {
  editingProductId = product.id;

  const form = $("productForm");

  form.elements.name.value = product.name || "";
  form.elements.brand.value = product.brand || "";
  form.elements.price.value = product.price || "";
  form.elements.sale_price.value = product.sale_price || "";
  form.elements.category.value = product.category || "unisex";
  form.elements.stock.value = product.stock ?? 0;
  form.elements.description.value = product.description || "";
  form.elements.is_active.checked = Boolean(product.is_active);

  selectedFiles = [];
  existingImages = getProductImages(product);

  $("productFormTitle").textContent = "РЕДАГУВАТИ ТОВАР";
  $("saveProductButton").textContent = "ЗБЕРЕГТИ ЗМІНИ";
  $("cancelEdit").classList.remove("admin-hidden");

  renderImagePreview();

  message("productMessage", "Редагування товару: " + product.name);

  $("productForm").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

$("cancelEdit").addEventListener("click", () => {
  resetProductForm();
  message("productMessage", "Редагування скасовано.");
});

$("adminProducts").addEventListener("click", async event => {
  const button = event.target.closest("button");
  if (!button) return;

  const id = button.dataset.edit ||
    button.dataset.toggle ||
    button.dataset.delete;

  const product = adminProducts.find(item => String(item.id) === String(id));

  if (!product) return;

  if (button.dataset.edit) {
    editProduct(product);
    return;
  }

  if (button.dataset.toggle) {
    const active = button.dataset.active === "true";

    const { error } = await db
      .from("products")
      .update({ is_active: !active })
      .eq("id", id);

    if (error) {
      alert("Помилка зміни статусу: " + error.message);
    } else {
      await loadAdminProducts();
    }

    return;
  }

  if (button.dataset.delete) {
    if (!confirm(`Видалити товар "${product.name}"?`)) return;

    const { error } = await db
      .from("products")
      .delete()
      .eq("id", id);

    if (error) {
      alert("Не вдалося видалити товар: " + error.message);
      return;
    }

    await deleteStorageImages(getProductImages(product));

    if (editingProductId === id) {
      resetProductForm();
    }

    await loadAdminProducts();
    alert("Товар видалено.");
  }
});

// ==============================
// ADD / UPDATE PRODUCT
// ==============================

$("productForm").addEventListener("submit", async event => {
  event.preventDefault();

  const button = $("saveProductButton");
  const form = new FormData(event.target);

  const price = Number(form.get("price"));
  const saleValue = String(form.get("sale_price") || "").trim();
  const salePrice = saleValue ? Number(saleValue) : null;
  const stock = Number(form.get("stock"));

  const name = String(form.get("name") || "").trim();
  const brand = String(form.get("brand") || "").trim();
  const description = String(form.get("description") || "").trim();

  if (!name || name.length > 150) {
    message("productMessage", "Перевір назву товару.");
    return;
  }

  if (!Number.isFinite(price) || price <= 0) {
    message("productMessage", "Перевір основну ціну.");
    return;
  }

  if (salePrice !== null &&
      (!Number.isFinite(salePrice) || salePrice <= 0 || salePrice >= price)) {
    message("productMessage", "Акційна ціна має бути меншою за звичайну.");
    return;
  }

  if (!Number.isInteger(stock) || stock < 0) {
    message("productMessage", "Залишок має бути цілим числом від 0.");
    return;
  }

  if (!editingProductId && selectedFiles.length === 0) {
    message("productMessage", "Додай хоча б одну фотографію товару.");
    return;
  }

  if (existingImages.length + selectedFiles.length > MAX_FILES) {
    message("productMessage", "Можна зберегти максимум 5 фотографій.");
    return;
  }

  const category = form.get("category");

  if (!["men", "women", "unisex"].includes(category)) {
    message("productMessage", "Невірна категорія.");
    return;
  }

  button.disabled = true;
  button.textContent = "ЗБЕРЕЖЕННЯ...";

  let uploadedUrls = [];

  try {
    uploadedUrls = await uploadProductImages(selectedFiles);

    const imageUrls = [...existingImages, ...uploadedUrls];

    if (!imageUrls.length) {
      throw new Error("У товару має бути хоча б одне фото.");
    }

    const product = {
      name,
      brand,
      price,
      sale_price: salePrice,
      category,
      stock,
      description,
      image_url: imageUrls[0],
      image_urls: imageUrls,
      is_active: form.get("is_active") === "on"
    };

    let result;

    if (editingProductId) {
      result = await db
        .from("products")
        .update(product)
        .eq("id", editingProductId);
    } else {
      result = await db
        .from("products")
        .insert(product);
    }

    if (result.error) throw result.error;

    // Видаляємо старі фото, які прибрали під час редагування.
    if (editingProductId) {
      const oldProduct = adminProducts.find(
        item => String(item.id) === String(editingProductId)
      );

      const removedImages = getProductImages(oldProduct || {})
        .filter(url => !imageUrls.includes(url));

      await deleteStorageImages(removedImages);
    }

    resetProductForm();

    message(
      "productMessage",
      editingProductId
        ? "Товар успішно оновлено!"
        : "Товар успішно додано!"
    );

    await loadAdminProducts();

  } catch (error) {
    console.error("Product save error:", error);

    if (uploadedUrls.length) {
      await deleteStorageImages(uploadedUrls);
    }

    message("productMessage", "Помилка: " + error.message);

  } finally {
    button.disabled = false;

    if (editingProductId) {
      button.textContent = "ЗБЕРЕГТИ ЗМІНИ";
    } else {
      button.textContent = "ДОДАТИ ТОВАР";
    }
  }
});

// ==============================
// ORDERS
// ==============================

async function loadAdminOrders() {
  const tbody = $("adminOrders");

  const { data, error } = await db
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    tbody.innerHTML = `
      <tr><td colspan="6">Помилка завантаження замовлень.</td></tr>
    `;
    return;
  }

  if (!data || !data.length) {
    tbody.innerHTML = `
      <tr><td colspan="6">Замовлень поки немає.</td></tr>
    `;
    return;
  }

  tbody.innerHTML = data.map(order => {
    const items = Array.isArray(order.items)
      ? order.items.map(item =>
          `${safe(item.name)} × ${Number(item.quantity)}`
        ).join("<br>")
      : "";

    const statuses = [
      ["pending", "Нове"],
      ["confirmed", "Підтверджено"],
      ["shipped", "Відправлено"],
      ["completed", "Виконано"],
      ["cancelled", "Скасовано"]
    ];

    return `
      <tr>
        <td>${safe(String(order.id).slice(0, 8))}</td>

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
            ${statuses.map(([value, label]) => `
              <option value="${value}"
                ${order.status === value ? "selected" : ""}>
                ${label}
              </option>
            `).join("")}
          </select>
        </td>

        <td>
          ${order.created_at
            ? new Date(order.created_at).toLocaleString("uk-UA")
            : "—"}
        </td>
      </tr>
    `;
  }).join("");
}

$("adminOrders").addEventListener("change", async event => {
  const id = event.target.dataset.status;
  if (!id) return;

  const { error } = await db
    .from("orders")
    .update({ status: event.target.value })
    .eq("id", id);

  if (error) {
    alert("Не вдалося змінити статус: " + error.message);
    await loadAdminOrders();
  }
});

// ==============================
// INITIALIZATION
// ==============================

if (!window.db) {
  message("loginMessage", "Supabase не підключений. Перевір supabase.js.");
} else {
  checkAdmin();
}
