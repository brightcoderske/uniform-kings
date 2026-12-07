import "@fortawesome/fontawesome-free/css/all.min.css";
import { request, asset, API } from "./api.js";
import { getCart, saveCart, addCart, countCart, totalCart } from "./store.js";
const SITE_URL = "https://uniformkings.co.ke";
const app = document.querySelector("#app"),
  money = (n) =>
    new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency: "KES",
      maximumFractionDigits: 0,
    }).format(+n || 0),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>'"]/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          "'": "&#39;",
          '"': "&quot;",
        })[c],
    ),
  toast = (m, type = "success") => {
    const e = document.querySelector("#toast");
    e.textContent = m;
    e.className = type;
    setTimeout(() => (e.className = ""), 3000);
  },
  go = (p) => {
    history.pushState({}, "", p);
    document.body.classList.add("route-loading");
    Promise.resolve(render()).finally(() => document.body.classList.remove("route-loading"));
  };
let cachedConfig = {};
try { cachedConfig = JSON.parse(localStorage.getItem("uk-config-cache") || "{}"); } catch {}
let me = null,
  config = cachedConfig,
  initialHomeRequest = location.pathname === "/" ? request("/catalog/home") : null;
let pageLoadRetries=0, pageLoadRetryTimer;
const sessionBootstrap = Promise.all([request("/auth/me"), request("/config")]);
const protectedStartup = location.pathname.startsWith("/admin") || ["/account", "/checkout"].includes(location.pathname);
if (protectedStartup) {
  try { [me, config] = await sessionBootstrap; localStorage.setItem("uk-config-cache", JSON.stringify(config)); } catch {}
} else {
  sessionBootstrap.then(([user, settings]) => {
    me = user; config = settings; localStorage.setItem("uk-config-cache", JSON.stringify(config));
    if (me?.role && me.role !== "customer") return go("/admin");
    const account = document.querySelector(".actions > a:first-child");
    if (account) { account.href = me ? "/account" : "/login"; const label=account.querySelector("small"); if(label) label.textContent=me ? me.name.split(" ")[0] : "Sign in"; }
  }).catch(() => {});
}
const icon = (n) => `<i class="fa-solid fa-${n}"></i>`;
const acceptedImageTypes=new Set(["image/jpeg","image/png","image/webp","image/avif"]), MAX_IMAGE_SIZE=2*1024*1024;
function approvedImages(files){const accepted=[],rejected=[];for(const file of files){if(!file?.size)continue;if(file.size>MAX_IMAGE_SIZE)rejected.push(`${file.name} is larger than 2 MB`);else if(!acceptedImageTypes.has(file.type))rejected.push(`${file.name} is not a supported image`);else accepted.push(file);}return {accepted,rejected};}
function legacyHeader() {
  return `<header class="top"><div class="mini"><div>Quality uniforms. Confident futures.</div><div><a href="tel:${esc(config.contact_phone || "")}">Help & support</a></div></div><div class="head wrap"><button class="menu" aria-label="Open menu">${icon("bars")}</button><a class="brand" href="/"><img src="/logo.jpeg" alt="Uniform Kings"><span><b>UNIFORM</b><em>KINGS</em></span></a><form class="search" action="/shop"><input name="q" placeholder="Search uniforms, school or product code" aria-label="Search"><button>${icon("magnifying-glass")}<span>Search</span></button></form><nav class="actions"><a href="${me ? (me.role === "customer" ? "/account" : "/admin") : "/login"}">${icon("user")}<small>${me ? esc(me.name.split(" ")[0]) : "Sign in"}</small></a><a href="/cart">${icon("bag-shopping")}<small>Cart</small><b class="cart-count">${countCart()}</b></a></nav></div><nav class="nav"><div class="wrap"><a href="/">Home</a><a href="/shop">Shop all</a><a href="/shop?category=school-uniforms">School uniforms</a><a href="/shop?category=corporate-uniforms">Corporate</a><a href="/shop?category=sportswear">Sportswear</a><a href="/shop?category=shoes">Shoes</a><a href="/shop?category=accessories">Accessories</a><a href="/shop">Offers</a></div></nav></header><aside class="drawer"><button class="drawer-close">${icon("xmark")}</button><a href="/">Home</a><a href="/shop">Shop all</a><a href="/shop">Categories</a><a href="/shop">Find a school</a><a href="${me ? "/account" : "/login"}">My account</a><a href="/cart">My cart</a></aside><div class="scrim"></div>`;
}
function legacyFooter() {
  return `<footer><div class="wrap foot"><div class="foot-brand"><a class="brand" href="/"><img src="/logo.jpeg" alt=""><span><b>UNIFORM</b><em>KINGS</em></span></a><p>Quality schoolwear and professional uniforms, made easier to find and order.</p></div><div><h4>Shop</h4><a href="/shop">School uniforms</a><a href="/shop">Corporate uniforms</a><a href="/shop">Sportswear</a><a href="/shop">Offers</a></div><div><h4>Customer care</h4><a href="/account">My orders</a><a href="/shop">Size guide</a><a href="/">Delivery information</a><a href="/">Returns & exchanges</a></div><div><h4>Uniform Kings</h4><a href="/">About us</a><a href="/">School partnerships</a><a href="/">Bulk orders</a><a href="/">Contact us</a></div></div><div class="copyright wrap"><span>© ${new Date().getFullYear()} Uniform Kings. All rights reserved.</span><span>Secure shopping • Customer privacy protected</span></div></footer><nav class="bottom"><a href="/">${icon("house")}<span>Home</span></a><a href="/shop">${icon("border-all")}<span>Shop</span></a><a href="/shop">${icon("school")}<span>Schools</span></a><a href="/cart">${icon("bag-shopping")}<span>Cart</span><b class="cart-count">${countCart()}</b></a></nav>`;
}
const legacyProductCard = (p) =>
  `<article class="product-card"><a class="product-img" href="/product/${esc(p.slug)}">${p.image_path ? `<img loading="lazy" src="${asset(p.image_path)}" alt="${esc(p.name)}">` : `<span>${icon("shirt")}</span>`}${p.is_new ? '<b class="pill">New</b>' : ""}</a><div class="product-body"><small>${esc(p.school_name || p.category_name || "Uniform Kings")}</small><a class="product-name" href="/product/${esc(p.slug)}">${esc(p.name)}</a><div class="price"><b>${money(p.price)}</b>${p.compare_price ? `<del>${money(p.compare_price)}</del>` : ""}</div><div class="stock ${p.stock > 0 ? "in" : "out"}">${p.stock > 0 ? "In stock" : "Out of stock"}</div><a class="btn add" href="/product/${esc(p.slug)}">Choose options</a></div></article>`;
async function legacyHome() {
  const d = await request("/catalog/home");
  return `${header()}<main><section class="hero"><div class="wrap hero-grid"><div><span class="eyebrow">Uniforms made simple</span><h1>Dress smart.<br><i>Learn confidently.</i></h1><p>Find quality school, corporate and institutional uniforms in the correct colours, sizes and designs.</p><div class="hero-buttons"><a class="btn primary" href="/shop">Shop uniforms ${icon("arrow-right")}</a><a class="btn ghost" href="/shop">Find your school</a></div><div class="trust"><span>${icon("shield-halved")} Quality checked</span><span>${icon("truck-fast")} Countrywide delivery</span><span>${icon("rotate-left")} Easy exchanges</span></div></div><div class="hero-art"><div class="crest"><img src="/logo.jpeg" alt="Uniform Kings"></div><div class="hero-note"><b>Everything they need.</b><span>One reliable shop.</span></div></div></div></section><section class="school-finder wrap"><div><span class="eyebrow">Quick school finder</span><h2>Find the right uniform, faster.</h2></div><form action="/shop"><div>${icon("school")}<input name="q" placeholder="Type a school name"></div><button class="btn primary">Find uniforms</button></form></section><section class="section wrap"><div class="section-head"><div><span class="eyebrow">Browse the range</span><h2>Shop by category</h2></div><a href="/shop">View all ${icon("arrow-right")}</a></div><div class="categories">${d.categories.length ? d.categories.map((c, i) => `<a href="/shop?category=${esc(c.slug)}"><span>${["shirt", "person-running", "shoe-prints", "bag-shopping", "user-tie", "mitten"][i % 6].split("").length ? icon(["shirt", "person-running", "shoe-prints", "bag-shopping", "user-tie", "mitten"][i % 6]) : ""}</span><b>${esc(c.name)}</b><small>${esc(c.description || "Shop collection")}</small></a>`).join("") : `<div class="empty wide">Categories will appear here as soon as the store team publishes them.</div>`}</div></section><section class="section products-section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">Selected for you</span><h2>Featured products</h2></div><a href="/shop">Shop all ${icon("arrow-right")}</a></div><div class="products">${d.products.length ? d.products.map(productCard).join("") : `<div class="empty wide">No products have been published yet. The catalogue is ready for the store team to add real stock.</div>`}</div></div></section><section class="promise wrap"><div><span>${icon("gem")}</span><b>Quality materials</b><p>Made for busy school days and professional teams.</p></div><div><span>${icon("ruler")}</span><b>Clear size choices</b><p>Simple options help you order with confidence.</p></div><div><span>${icon("shield")}</span><b>Secure checkout</b><p>Only payment methods approved by the store are shown.</p></div><div><span>${icon("headset")}</span><b>Real support</b><p>Get help before and after your purchase.</p></div></section></main>${footer()}`;
}
async function shop() {
  const sp = new URLSearchParams(location.search),
    [catalog, filters] = await Promise.all([
      request("/products?" + new URLSearchParams([...sp, ["paged","1"], ["per_page","25"]])),
      request("/filters"),
    ]);
  const products=catalog.items || [], page=catalog.page || 1;
  const pageLink=(next)=>{const params=new URLSearchParams(sp);params.set("page",next);return `/shop?${params}`;};
  const pagination=catalog.pages>1 ? `<nav class="catalog-pagination" aria-label="Product pages"><span>Showing ${(page-1)*catalog.per_page+1}–${Math.min(page*catalog.per_page,catalog.total)} of ${catalog.total}</span><div>${page>1?`<a href="${pageLink(page-1)}">${icon("arrow-left")} Previous</a>`:""}<b>Page ${page} of ${catalog.pages}</b>${page<catalog.pages?`<a href="${pageLink(page+1)}">Next ${icon("arrow-right")}</a>`:""}</div></nav>` : `<div class="catalog-count">Showing ${catalog.total} product${catalog.total===1?"":"s"}</div>`;
  window.__catalogPage={ total:catalog.total, html:pagination };
  const offersOnly = sp.get("offer") === "1";
  const selectedCategory = filters.categories.find((item) => item.slug === sp.get("category"));
  const shopHeading = offersOnly ? "Uniform Offers in Kenya" : selectedCategory ? `${selectedCategory.name} in Kenya` : "School Uniforms, Shoes & Workwear in Kenya";
  setSeo({ title:`${shopHeading} | Uniform Kings`, description:`Shop ${selectedCategory?.name || "school uniforms, school shoes, sweaters, shirts, trousers, sportswear and corporate uniforms"} online from Uniform Kings with convenient ordering and delivery in Kenya.`, path:location.pathname + location.search });
  return `${header()}<main class="wrap shop-page"><div class="crumb">Home / ${offersOnly ? "Offers" : "Shop"}</div><div class="shop-title"><div><span class="eyebrow">Uniform Kings catalogue</span><h1>${offersOnly ? "Current offers" : "Shop uniforms"}</h1><p>${products.length} product${products.length === 1 ? "" : "s"} available</p></div><button class="filter-toggle">${icon("sliders")} Filters</button></div><div class="shop-grid"><aside class="filters"><h3>Filter products</h3><form action="/shop">${offersOnly ? '<input type="hidden" name="offer" value="1">' : ""}<label>Search<input name="q" value="${esc(sp.get("q") || "")}" placeholder="Product or school"></label><label>Category<select name="category"><option value="">All categories</option>${filters.categories.map((x) => `<option value="${x.slug}" ${sp.get("category") === x.slug ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label><label>School<select name="school"><option value="">All schools</option>${filters.schools.map((x) => `<option value="${x.slug}" ${sp.get("school") === x.slug ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label><button class="btn primary">Apply filters</button><a href="${offersOnly ? "/shop?offer=1" : "/shop"}">Clear filters</a></form></aside><div class="products">${products.length ? products.map(productCard).join("") : `<div class="empty wide">${offersOnly ? "No offers are active right now." : "No published products match these filters."}</div>`}</div></div></main>${footer()}`;
}
async function legacyProduct(slug) {
  const p = await request("/products/" + slug);
  window.__product = p;
  return `${header()}<main class="wrap product-page"><div class="crumb">Home / Shop / ${esc(p.name)}</div><div class="product-grid"><div class="gallery"><div class="main-photo">${p.images.length ? `<img src="${asset(p.images[0].image_path)}" alt="${esc(p.images[0].alt_text || p.name)}">` : `<span>${icon("shirt")}</span>`}</div><div class="thumbs">${p.images.map((x) => `<button><img src="${asset(x.image_path)}" alt="${esc(x.alt_text || p.name)}"></button>`).join("")}</div></div><section class="details"><span class="eyebrow">${esc(p.school_name || p.category_name || "Uniform Kings")}</span><h1>${esc(p.name)}</h1><div class="sku">Product code: ${esc(p.sku)}</div><div class="detail-price">${money(p.price)} ${p.compare_price ? `<del>${money(p.compare_price)}</del>` : ""}</div><p>${esc(p.short_description || "A quality uniform item from Uniform Kings.")}</p><form id="add-form"><label>Choose size and colour<select name="variant" required><option value="">Select an available option</option>${p.variants.map((v) => `<option value="${v.id}" ${v.stock < 1 ? "disabled" : ""}>${esc([v.size, v.colour].filter(Boolean).join(" • ") || "Standard")} — ${v.stock > 0 ? `${v.stock} available` : "Out of stock"}</option>`).join("")}</select></label><div class="buy-row"><input name="quantity" type="number" min="1" max="50" value="1"><button class="btn primary" ${p.variants.some((v) => v.stock > 0) ? "" : "disabled"}>${icon("bag-shopping")} Add to cart</button></div></form><div class="share"><b>Share this product</b><button data-share>${icon("share-nodes")} Share link</button></div><div class="assurances"><div>${icon("truck")}<span><b>Flexible delivery</b><small>Choose an available delivery or pickup method at checkout.</small></span></div><div>${icon("rotate-left")}<span><b>Exchange support</b><small>Contact our team promptly if the size is not right.</small></span></div></div></section></div><section class="description"><h2>Product details</h2><p>${esc(p.description || p.short_description || "More product information will be provided by the store team.")}</p></section></main>${footer()}`;
}



async function adminCategories() {
  const data = await request("/admin/categories");
  window.__adminCategories=data;
  return `<div class="admin-shell">${adminSide("categories")}<main>${adminTop("Categories")}<div class="admin-content"><div class="admin-heading"><div><h1>Categories</h1><p>Create, organise and edit the collections customers browse.</p></div></div><form class="data-card category-editor category-add" data-admin-form="category"><div class="form-grid"><label>Category name<input name="name" required></label><label>Display order<input name="sort_order" type="number" value="0"></label><label class="full">Description<textarea name="description"></textarea></label></div><button class="btn primary">${icon("plus")} Add category</button></form><section class="data-card"><div class="data-head"><div><h3>Shop categories</h3><small>${data.length} categor${data.length===1?"y":"ies"}</small></div></div><div class="table-wrap"><table><thead><tr><th>Category</th><th>Description</th><th>Order</th><th>Visibility</th><th></th></tr></thead><tbody>${data.length?data.map((c)=>`<tr><td><b>${esc(c.name)}</b><small>/${esc(c.slug)}</small></td><td>${esc(c.description || "—")}</td><td>${c.sort_order || 0}</td><td><span class="status ${c.is_active?"active":""}">${c.is_active?"Visible":"Hidden"}</span></td><td><button class="table-edit" type="button" data-edit-category="${c.id}">${icon("pen")} Edit</button></td></tr>`).join(""):'<tr><td colspan="5"><div class="empty">No categories yet.</div></td></tr>'}</tbody></table></div></section><div class="catalog-modal" data-category-modal hidden><button type="button" class="modal-backdrop" data-close-category aria-label="Close"></button><form class="data-card category-editor" data-category-edit=""><div class="category-editor-head"><b>Edit category</b><button type="button" data-close-category aria-label="Close">${icon("xmark")}</button></div><div class="form-grid"><label>Name<input name="name" required></label><label>URL slug<input name="slug"></label><label>Display order<input name="sort_order" type="number"></label><label><input name="is_active" type="checkbox"> Visible in shop</label><label class="full">Description<textarea name="description"></textarea></label><label class="full">SEO title<input name="seo_title" maxlength="190"></label><label class="full">SEO description<textarea name="seo_description" maxlength="300"></textarea></label></div><button class="btn primary">Save category</button></form></div></div></main></div>`;
}

const variantKey = (size, colour) => JSON.stringify([size || "", colour || ""]);
const listValues = (value) => [...new Set(String(value || "").split(",").map((item) => item.trim()).filter(Boolean))];
function variantCombos(form) {
  const sizes = listValues(form.elements.sizes?.value), colours = listValues(form.elements.colours?.value);
  return (sizes.length ? sizes : [""]).flatMap((size) => (colours.length ? colours : [""]).map((colour) => ({ size, colour })));
}
const variantStockSection = () => `<div class="full variant-stock"><b>Stock per option</b><small>Enter the quantity on hand for each size and colour. Options update as you edit sizes and colours.</small><div class="variant-stock-grid" data-variant-stock></div></div>`;
function renderVariantStock(form) {
  const target = form.querySelector("[data-variant-stock]");
  if (!target) return;
  form.__variantStock ||= new Map(form.id === "edit-product-form" ? window.__variantStockSeed || [] : []);
  target.innerHTML = variantCombos(form).map(({ size, colour }) => `<label>${esc([size, colour].filter(Boolean).join(" / ") || "Standard")}<input type="number" min="0" step="1" data-stock-key="${esc(variantKey(size, colour))}" value="${form.__variantStock.get(variantKey(size, colour)) ?? 0}"></label>`).join("");
}
const variantsWithStock = (form) => variantCombos(form).map(({ size, colour }) => ({ size, colour, stock: form.__variantStock?.get(variantKey(size, colour)) || 0 }));
document.addEventListener("input", (event) => {
  const form = event.target.closest("#better-product-form, #edit-product-form");
  if (!form) return;
  if (event.target.dataset.stockKey !== undefined) form.__variantStock.set(event.target.dataset.stockKey, Math.max(0, Math.floor(+event.target.value || 0)));
  else if (["sizes", "colours"].includes(event.target.name)) renderVariantStock(form);
});

function productMetadataFields(product = {}) {
  const selected = (value, expected) => String(value || "").toLowerCase() === expected ? "selected" : "";
  return `<label>Brand<input name="brand" value="${esc(product.brand || "Uniform Kings")}" maxlength="120"></label><label>Product type<input name="product_type" value="${esc(product.product_type || "")}" placeholder="e.g. School shoes"></label><label>Gender<select name="gender"><option value="">Not specified</option><option ${selected(product.gender,"unisex")}>Unisex</option><option ${selected(product.gender,"boys")}>Boys</option><option ${selected(product.gender,"girls")}>Girls</option><option ${selected(product.gender,"men")}>Men</option><option ${selected(product.gender,"women")}>Women</option></select></label><label>Age group<select name="age_group"><option value="">Not specified</option><option ${selected(product.age_group,"kids")}>Kids</option><option ${selected(product.age_group,"teen")}>Teen</option><option ${selected(product.age_group,"adult")}>Adult</option><option ${selected(product.age_group,"all ages")}>All ages</option></select></label><label>Material<input name="material" value="${esc(product.material || "")}" placeholder="e.g. Cotton blend"></label><label>Google product category<input name="google_product_category" value="${esc(product.google_product_category || "")}" placeholder="e.g. Apparel & Accessories > Clothing"></label><label class="full">Research/source URL <small>Internal reference only</small><input name="source_url" type="url" value="${esc(product.source_url || "")}"></label>`;
}

async function adminSchools() {
  const data = await request("/admin/schools");
  return `<div class="admin-shell">${adminSide("schools")}<main>${adminTop("Schools")}<div class="admin-content"><div class="admin-heading"><div><h1>Schools</h1><p>Schools are catalogue groupings managed by the store, not customer accounts.</p></div></div><form class="quick-form" data-admin-form="school"><input name="name" placeholder="School name" required><input name="location" placeholder="Location"><select name="school_type"><option value="">School type</option><option>Primary</option><option>Secondary</option><option>College</option></select><button class="btn primary">${icon("plus")} Add school</button></form><section class="data-card"><div class="data-head"><div><h3>Partner schools</h3><small>${data.length} record${data.length === 1 ? "" : "s"}</small></div></div><div class="table-wrap"><table><thead><tr><th>School</th><th>Location</th><th>Type</th><th>Visibility</th></tr></thead><tbody>${data.length ? data.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.location || "—")}</td><td>${esc(s.school_type || "—")}</td><td><span class="status ${s.is_active ? "active" : ""}">${s.is_active ? "Active" : "Hidden"}</span></td></tr>`).join("") : '<tr><td colspan="4"><div class="empty">No schools added yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminProductNew() {
  window.__editingProduct = null;
  const filters = await request("/filters");
  return `<div class="admin-shell">${adminSide("products")}<main>${adminTop("Add product")}<div class="admin-content"><div class="admin-heading"><div><h1>Add product</h1><p>Use comma-separated sizes and colours, then enter the stock for each option.</p></div><a class="btn ghost" href="/admin/products">Cancel</a></div><form id="better-product-form" class="data-card product-form"><div class="form-grid"><label>Product name<input name="name" required maxlength="190"></label><label>Category<select name="category_id"><option value="">General catalogue</option>${filters.categories.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label><label>School (optional)<select name="school_id"><option value="">Not school-specific</option>${filters.schools.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label><label>Price (KES)<input name="price" type="number" min="0" step="0.01" required></label><label>Previous price (optional)<input name="compare_price" type="number" min="0" step="0.01"></label><label>Sizes <small>Separate with commas</small><input name="sizes" placeholder="e.g. 38, 39, 40, 41"></label><label>Colours <small>Separate with commas</small><input name="colours" placeholder="e.g. Black, Brown, Navy"></label>${variantStockSection()}<label>Product images <small>Select up to 16 images</small><input name="images" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif"></label><label class="full">Short description<textarea name="short_description" maxlength="300"></textarea></label><label class="full">Full description<textarea name="description"></textarea></label><label>Status<select name="status"><option value="active">Active</option><option value="draft">Draft</option></select></label><label><input name="is_featured" type="checkbox"> Feature on homepage</label><label><input name="is_new" type="checkbox"> Mark as new</label></div><div class="form-actions"><button class="btn primary">Save product and options</button></div></form></div></main></div>`;
}

async function adminCheckout() {
  const data = await request("/admin/checkout");
  return `<div class="admin-shell">${adminSide("checkout")}<main>${adminTop("Checkout options")}<div class="admin-content"><div class="admin-heading"><div><h1>Checkout options</h1><p>Turn methods on or off. Only one enabled method can be the default.</p></div></div><div class="checkout-admin">${data.map((m) => { let cfg={};try{cfg=typeof m.config_json === "string" ? JSON.parse(m.config_json) : m.config_json || {}}catch{} return `<form data-method="${m.id}"><div class="method-icon">${icon(m.code === "whatsapp" ? "comment-dots" : "credit-card")}</div><div class="method-fields"><label class="switch"><input type="checkbox" name="is_enabled" ${m.is_enabled ? "checked" : ""}><span></span><b>Enabled</b></label><label class="default-choice"><input type="radio" name="default-checkout" ${m.is_default ? "checked" : ""} ${m.is_enabled ? "" : "disabled"}><b>Use as default checkout</b></label><label>Display name<input name="name" value="${esc(m.name)}" required></label><label>Customer instructions<textarea name="instructions">${esc(m.instructions || "")}</textarea></label>${m.code === "whatsapp" ? `<label>WhatsApp number<input name="whatsapp_number" value="${esc(cfg.whatsapp_number || "")}" placeholder="2547…"></label>` : ""}</div><button class="btn primary">Save changes</button></form>`; }).join("")}</div></div></main></div>`;
}


async function adminOffers() {
  const products = await request("/admin/products");
  const offers = products.filter((p) => +p.compare_price > +p.price);
  return `<div class="admin-shell">${adminSide("offers")}<main>${adminTop("Offers")}<div class="admin-content"><div class="admin-heading"><div><h1>Offers</h1><p>An offer is active when Previous price is higher than the current Price.</p></div><a class="btn primary" href="/admin/products">Manage products</a></div><section class="data-card"><div class="data-head"><div><h3>Active offers</h3><small>${offers.length} discounted product${offers.length === 1 ? "" : "s"}</small></div></div><div class="table-wrap"><table><thead><tr><th>Product</th><th>Previous price</th><th>Offer price</th><th>Saving</th><th></th></tr></thead><tbody>${offers.length ? offers.map((p) => `<tr><td><b>${esc(p.name)}</b><small>${esc(p.category_name || "General catalogue")}</small></td><td>${money(p.compare_price)}</td><td><b>${money(p.price)}</b></td><td><span class="status active">Save ${Math.round((1 - +p.price / +p.compare_price) * 100)}%</span></td><td><a class="table-edit" href="/admin/products/${p.id}/edit">${icon("pen")} Edit offer</a></td></tr>`).join("") : '<tr><td colspan="5"><div class="empty">No offers yet. Edit a product and enter a Previous price above its current Price.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminHeroImages() {
  const images = await request("/admin/hero-images");
  return `<div class="admin-shell">${adminSide("hero")}<main>${adminTop("Hero images")}<div class="admin-content"><div class="admin-heading"><div><h1>Homepage hero images</h1><p>Use dedicated, high-quality banner images. Product photos are no longer used for the hero.</p></div></div><form id="hero-image-form" class="data-card product-form"><div class="hero-size-guide"><b>Recommended sizes</b><span>Desktop: 1920 × 760 px</span><span>Mobile: 900 × 1200 px</span><small>Use JPG, WebP, PNG or AVIF under 5 MB. Keep the subject near the centre; the image will crop, never stretch.</small></div><div class="form-grid"><label>Desktop image<input name="desktop_image" type="file" required accept="image/jpeg,image/png,image/webp,image/avif"></label><label>Mobile image <small>Optional but recommended</small><input name="mobile_image" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label><label>Image description<input name="alt_text" maxlength="190" placeholder="e.g. Students wearing school uniforms"></label><label>Display order<input name="sort_order" type="number" min="0" value="0"></label></div><div class="form-actions"><button class="btn primary">${icon("upload")} Upload hero image</button></div></form><section class="data-card"><div class="data-head"><div><h3>Hero gallery</h3><small>${images.length} image${images.length === 1 ? "" : "s"}</small></div></div><div class="hero-admin-grid">${images.length ? images.map((image) => `<article><img src="${asset(image.image_path)}" alt="${esc(image.alt_text || "Homepage hero")}"><div><b>${esc(image.alt_text || "Homepage banner")}</b><small>Order ${image.sort_order} · ${image.is_active ? "Visible" : "Hidden"}</small><span><button class="btn ghost" data-hero-toggle="${image.id}" data-active="${image.is_active ? 0 : 1}">${image.is_active ? "Hide" : "Show"}</button><button class="btn danger" data-hero-delete="${image.id}">Delete</button></span></div></article>`).join("") : '<div class="empty wide">No hero images uploaded yet.</div>'}</div></section></div></main></div>`;
}

async function adminInventory() {
  const products = await request("/admin/products");
  return `<div class="admin-shell">${adminSide("inventory")}<main>${adminTop("Inventory")}<div class="admin-content"><div class="admin-heading"><div><h1>Inventory</h1><p>Live stock across every product option.</p></div><a class="btn primary" href="/admin/products/new">${icon("plus")} Add product</a></div><section class="data-card"><div class="data-head"><div><h3>Stock levels</h3><small>${products.length} product${products.length === 1 ? "" : "s"}</small></div></div><div class="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Available stock</th><th>Stock state</th><th></th></tr></thead><tbody>${products.length ? products.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.category_name || "General")}</td><td><b>${p.stock}</b></td><td><span class="status ${+p.stock > 5 ? "active" : "pending"}">${+p.stock > 5 ? "In stock" : +p.stock ? "Low stock" : "Out of stock"}</span></td><td><a class="table-edit" href="/admin/products/${p.id}/edit">Edit</a></td></tr>`).join("") : '<tr><td colspan="5"><div class="empty">No inventory yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminSettings() {
  const data = await request("/admin/settings");
  return `<div class="admin-shell">${adminSide("settings")}<main>${adminTop("Store settings")}<div class="admin-content"><div class="admin-heading"><div><h1>Store settings</h1><p>Update the public contact details shown across the shop.</p></div></div><form id="store-settings-form" class="data-card product-form"><div class="form-grid"><label>Store name<input name="site_name" value="${esc(data.site_name || "Uniform Kings")}" required></label><label>Contact phone<input name="contact_phone" value="${esc(data.contact_phone || "")}" inputmode="tel"></label><label>Contact email<input name="contact_email" value="${esc(data.contact_email || "")}" type="email"></label><label>WhatsApp number<input name="whatsapp_number" value="${esc(data.whatsapp_number || "")}" inputmode="tel"></label></div><div class="form-actions"><button class="btn primary">Save settings</button></div></form></div></main></div>`;
}

async function adminUsers() {
  const sp = new URLSearchParams(location.search);
  const { roles, users } = await request(`/admin/users?${new URLSearchParams({ q: sp.get("q") || "" })}`);
  const roleLabel = (role) => role.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
  const rowsHtml = users.map((user) => `<tr><td><b>${esc(user.name)}</b></td><td>${esc(user.email)}</td><td><span class="status ${user.status === "active" ? "active" : ""}">${esc(user.status)}</span></td><td>${+user.id === +me.id ? `<b>${roleLabel(user.role)}</b><small>Your account</small>` : `<select data-user-role="${user.id}" data-current="${esc(user.role)}" aria-label="Role for ${esc(user.name)}">${roles.map((role) => `<option value="${role}" ${user.role === role ? "selected" : ""}>${roleLabel(role)}</option>`).join("")}</select>`}</td></tr>`).join("");
  return `<div class="admin-shell">${adminSide("users")}<main>${adminTop("Team & roles")}<div class="admin-content"><div class="admin-heading"><div><h1>Team & roles</h1><p>New team members create a normal account first, then you assign their role here. Customers have no admin access.</p></div></div><form class="admin-product-filters" data-user-search><label>${icon("magnifying-glass")}<input name="q" value="${esc(sp.get("q") || "")}" placeholder="Search name or email"></label><button class="btn primary">Search</button><a href="/admin/users">Clear</a></form><section class="data-card"><div class="data-head"><div><h3>Accounts</h3><small>${users.length} account${users.length === 1 ? "" : "s"}${users.length >= 200 ? " · search to narrow the list" : ""}</small></div></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Role</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="4"><div class="empty">No matching accounts.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

document.addEventListener("change", async (event) => {
  const select = event.target.closest("[data-user-role]");
  if (!select) return;
  const previous = select.dataset.current;
  if (select.value === "super_admin" && !confirm("Super admins can change everyone's role. Continue?")) { select.value = previous; return; }
  select.disabled = true;
  try { await request(`/admin/users/${select.dataset.userRole}`, { method:"PATCH", body:JSON.stringify({ role:select.value }) }); select.dataset.current = select.value; toast("Role updated."); }
  catch (error) { select.value = previous; toast(error.message, "error"); }
  finally { select.disabled = false; }
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!form.matches("[data-user-search]")) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const q = String(new FormData(form).get("q") || "").trim();
  go(`/admin/users${q ? `?${new URLSearchParams({ q })}` : ""}`);
}, true);

function recoveryPage(reset = false) {
  return `${header()}<main class="auth-page"><section><a class="brand" href="/"><img src="/logo.jpeg"><span><b>UNIFORM KINGS</b><em>QUALITY UNIFORMS · PROUD FUTURES</em></span></a><span class="eyebrow">Account security</span><h1>${reset ? "Choose a new password" : "Reset your password"}</h1><p>${reset ? "Enter a strong new password to continue shopping." : "Enter your email and we will send a secure reset link."}</p><form id="${reset ? "reset-password-form" : "forgot-password-form"}">${reset ? "" : '<label>Email address<input type="email" name="email" required autocomplete="email"></label>'}${reset ? '<label>New password<input type="password" name="password" minlength="8" required autocomplete="new-password"></label>' : ""}<button class="btn primary">${reset ? "Save new password" : "Send reset link"}</button></form><small><a href="/login">Back to sign in</a></small></section><aside><img src="/logo.jpeg" alt=""><h2>Shop with confidence.</h2></aside></main>${footer()}`;
}

async function render() {
  clearTimeout(pageLoadRetryTimer);
  window.scrollTo(0, 0);
  let path = location.pathname;
  if (me && me.role !== "customer" && !path.startsWith("/admin")) { history.replaceState({}, "", "/admin"); path = "/admin"; }
  const privatePage = path.startsWith("/admin") || ["/account", "/cart", "/checkout", "/wishlist", "/login", "/register", "/forgot-password", "/reset-password"].includes(path);
  setSeo({ title:"Uniform Kings Kenya | Quality Uniforms", description:"Shop school uniforms, school shoes, sportswear and professional uniforms from Uniform Kings Kenya.", path, robots:privatePage ? "noindex,nofollow" : undefined });
  try {
    if (path === "/") app.innerHTML = await storefrontHome();
    else if (path === "/shop") app.innerHTML = await shop();
    else if (path.startsWith("/product/")) app.innerHTML = await product(decodeURIComponent(path.split("/").pop()));
    else if (path === "/cart") app.innerHTML = cartPage();
    else if (path === "/checkout") app.innerHTML = await checkout();
    else if (path === "/login") app.innerHTML = authPage("login");
    else if (path === "/register") app.innerHTML = authPage("register");
    else if (path === "/forgot-password") app.innerHTML = recoveryPage();
    else if (path === "/reset-password") app.innerHTML = recoveryPage(true);
    else if (["/about", "/delivery", "/returns", "/privacy", "/terms", "/refunds"].includes(path)) app.innerHTML = informationPage(path.slice(1));
    else if (path === "/schools") app.innerHTML = await schoolsPage();
    else if (path.startsWith("/school/")) app.innerHTML = await schoolPage(decodeURIComponent(path.split("/").pop()));
    else if (path === "/packages") app.innerHTML = await packagesPage();
    else if (path.startsWith("/package/")) app.innerHTML = await packagePage(decodeURIComponent(path.split("/").pop()));
    else if (path === "/wishlist") app.innerHTML = await wishlistPage();
    else if (path === "/track") app.innerHTML = trackPage();
    else if (path === "/bulk-orders") app.innerHTML = bulkOrdersPage();
    else if (path === "/contact") app.innerHTML = contactPage();
    else if (path === "/size-guide") app.innerHTML = sizeGuidePage();
    else if (path === "/faq") app.innerHTML = faqPage();
    else if (path === "/offers") { history.replaceState({}, "", "/shop?offer=1"); app.innerHTML = await shop(); }
    else if (path === "/new-arrivals") { history.replaceState({}, "", "/shop?new=1"); app.innerHTML = await shop(); }
    else if (path === "/account") app.innerHTML = await account();
    else if (path === "/admin") app.innerHTML = await adminDashboard();
    else if (path === "/admin/products") app.innerHTML = await adminProducts();
    else if (/^\/admin\/products\/\d+\/edit$/.test(path)) app.innerHTML = await adminProductEdit(path.split("/")[3]);
    else if (path === "/admin/products/new") app.innerHTML = await adminProductNew();
    else if (path === "/admin/categories") app.innerHTML = await adminCategories();
    else if (path === "/admin/schools") app.innerHTML = await adminSchools();
    else if (path === "/admin/offers") app.innerHTML = await adminOffers();
    else if (path === "/admin/hero-images") app.innerHTML = await adminHeroImages();
    else if (path === "/admin/orders") app.innerHTML = await betterAdminOrders();
    else if (path === "/admin/walkins") app.innerHTML = await adminWalkins();
    else if (path === "/admin/inventory") app.innerHTML = await adminInventory();
    else if (path === "/admin/settings") app.innerHTML = await adminSettings();
    else if (path === "/admin/users") app.innerHTML = await adminUsers();
    else if (path.startsWith("/admin/receipt/")) app.innerHTML = await orderDetailPage(path.split("/").pop());
    else if (path === "/admin/checkout") app.innerHTML = await adminCheckout();
    else if (path === "/admin/reports") app.innerHTML = await adminReports();
    else if (path === "/admin/coupons") app.innerHTML = await adminCoupons();
    else if (path === "/admin/reviews") app.innerHTML = await adminReviews();
    else if (path === "/admin/returns") app.innerHTML = await adminReturns();
    else if (path === "/admin/quotes") app.innerHTML = await adminQuotes();
    else if (path === "/admin/messages") app.innerHTML = await adminMessages();
    else if (path === "/admin/customers") app.innerHTML = await adminCustomers();
    else if (path === "/admin/delivery") app.innerHTML = await adminDelivery();
    else if (path === "/admin/packages") app.innerHTML = await adminPackages();
    else if (path === "/admin/stock") app.innerHTML = await adminStock();
    else if (path === "/admin/import") app.innerHTML = adminImport();
    else app.innerHTML = `${header()}<main class="not-found"><h1>404</h1><p>We could not find that page.</p><a class="btn primary" href="/">Go home</a></main>${footer()}`;
    if (!path.startsWith("/admin") && !document.querySelector("#product-helper"))
      app.insertAdjacentHTML("beforeend", chatWidget());
    bind();
    enhanceInputs();
    startProductImageLoops();
    if (location.hash) requestAnimationFrame(() => document.querySelector(location.hash)?.scrollIntoView({ behavior:"smooth", block:"start" }));
    if (path === "/") startHeroSlides();
    pageLoadRetries=0;
    if (path === "/admin" && document.querySelector("#sales-chart")) {
      const d = window.__dashboard;
      const { Chart } = await import("chart.js/auto");
      new Chart(document.querySelector("#sales-chart"), { type: "line", data: { labels: d.sales.map((x) => new Date(x.day).toLocaleDateString("en-KE", { month: "short", day: "numeric" })), datasets: [{ data: d.sales.map((x) => x.total), borderColor: "#c9972d", backgroundColor: "rgba(201,151,45,.12)", fill: true, tension: .35 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true }, x: { grid: { display: false } } }, responsive: true, maintainAspectRatio: false } });
      if (document.querySelector("#monthly-chart"))
        new Chart(document.querySelector("#monthly-chart"), { type: "bar", data: { labels: (d.monthly || []).map((x) => new Date(`${x.period}-01`).toLocaleDateString("en-KE", { month: "short", year: "2-digit" })), datasets: [{ data: (d.monthly || []).map((x) => x.total), backgroundColor: "#071a3d", borderRadius: 6 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true }, x: { grid: { display: false } } }, responsive: true, maintainAspectRatio: false } });
    }
  } catch (e) { console.error("Page data failed to load",e); if (path.startsWith("/admin") && app.querySelector(".admin-shell")) toast(import.meta.env.DEV ? `Could not load: ${e.message}` : "Store data could not load. Please try again.", "error"); else if(pageLoadRetries<2){pageLoadRetries++;app.innerHTML=`<main class="boot"><img src="/logo.jpeg" alt="Uniform Kings"><i class="fa-solid fa-spinner fa-spin"></i><b>Preparing Uniform Kings…</b></main>`;pageLoadRetryTimer=setTimeout(()=>render(),1000*pageLoadRetries);}else app.innerHTML=`${header()}<main class="not-found"><h1>Store temporarily unavailable</h1><p>We could not reach the catalogue service.</p><button class="btn primary" data-page-retry>Retry now</button></main>${footer()}`; }
  if(location.pathname==="/admin/walkins"&&window.__walkinProducts){const list=document.querySelector(".pos-product-list");if(list&&!document.querySelector("[data-pos-search]")){list.insertAdjacentHTML("beforebegin",`<label class="pos-search">${icon("magnifying-glass")}<input data-pos-search placeholder="Search product, category or school" autocomplete="off"><small data-pos-count>${window.__walkinProducts.length} available products</small></label>`);list.querySelectorAll("[data-pos-product]").forEach((button,index)=>{const product=window.__walkinProducts[index];button.dataset.searchText=[product.name,product.category_name,product.school_name].filter(Boolean).join(" ").toLowerCase();button.insertAdjacentHTML("afterbegin",product.image_path?`<img src="${asset(product.image_path)}" alt="${esc(product.name)}">`:`<span class="pos-product-placeholder">${icon("shirt")}</span>`);});}}
}

document.addEventListener("click", async (event) => {
  const adminMenu = event.target.closest(".admin-menu");
  if (adminMenu) {
    document.body.classList.toggle("admin-menu-open");
    let scrim = document.querySelector(".admin-scrim");
    if (!scrim) {
      scrim = document.createElement("button");
      scrim.className = "admin-scrim";
      scrim.setAttribute("aria-label", "Close navigation");
      document.body.append(scrim);
    }
    return;
  }
  if (event.target.closest(".admin-scrim")) {
    document.body.classList.remove("admin-menu-open");
    event.target.closest(".admin-scrim").remove();
    return;
  }
  const link = event.target.closest('a[href^="/"]');
  if (link && !event.ctrlKey && !event.metaKey) { event.preventDefault(); document.body.classList.remove("menu-open", "admin-menu-open"); document.querySelector(".admin-scrim")?.remove(); go(link.getAttribute("href")); return; }
  const imageButton = event.target.closest("[data-product-image]");
  if (imageButton) { document.querySelector("#main-product-image").src = imageButton.dataset.productImage; return; }
  const option = event.target.closest(".option-box");
  if (option) { option.classList.toggle("selected"); updateSelectedOptions(); return; }
  const helper = event.target.closest(".helper-toggle");
  if (helper) { document.querySelector("#product-helper").classList.toggle("open"); return; }
  const helperQuestion = event.target.closest("[data-helper-question]");
  if (helperQuestion) { const form=document.querySelector("#helper-search"); form.q.value=helperQuestion.dataset.helperQuestion; form.requestSubmit(); return; }
  if (event.target.closest("[data-close-helper]")) { document.querySelector("#product-helper")?.classList.remove("open"); return; }
});

function updateSelectedOptions() {
  const sizes = [...document.querySelectorAll(".option-box.selected[data-size]")].map((b) => b.dataset.size);
  const colours = [...document.querySelectorAll(".option-box.selected[data-colour]")].map((b) => b.dataset.colour);
  const count = Math.max(1, sizes.length || 1) * Math.max(1, colours.length || 1);
  const status = document.querySelector(".selected-options");
  if (status) status.textContent = (sizes.length || colours.length) ? `${count} option${count === 1 ? "" : "s"} selected — each will appear separately in your cart.` : "Choose options to add them as separate cart items.";
}

document.addEventListener("submit", async (event) => {
  if (event.target.id === "store-settings-form") {
    event.preventDefault();
    const button = event.target.querySelector("button"); button.disabled = true; button.textContent = "Saving…";
    try { await request("/admin/settings", { method: "PATCH", body: JSON.stringify(Object.fromEntries(new FormData(event.target))) }); config = await request("/config"); button.textContent = "Saved"; toast("Store settings saved."); }
    catch (error) { toast(error.message, "error"); button.disabled = false; button.textContent = "Save settings"; }
    return;
  }
  const form = event.target;
  if (form.id === "variant-add-form") {
    event.preventDefault(); const p = window.__product; const sizes = [...form.querySelectorAll("[data-size].selected")].map((b) => b.dataset.size) || []; const colours = [...form.querySelectorAll("[data-colour].selected")].map((b) => b.dataset.colour) || []; const qty = Math.max(1, +form.querySelector("[name=quantity-visible]").value || 1); const wantedSizes = sizes.length ? sizes : [""]; const wantedColours = colours.length ? colours : [""]; let added = 0;
    for (const size of wantedSizes) for (const colour of wantedColours) { const variant = p.variants.find((v) => (v.size || "") === size && (v.colour || "") === colour && v.stock > 0); if (variant) { addCart(p, variant, qty); added++; } }
    if (!added) return toast("Choose an available size and colour combination.", "error"); toast(`${added} option${added === 1 ? "" : "s"} added as separate cart items.`); go("/cart");
  }
  if (form.id === "real-checkout-form") {
    event.preventDefault(); const button = form.querySelector("#checkout-start"); button.disabled = true; const b = Object.fromEntries(new FormData(form)); b.items = getCart().map((i) => ({ variant_id: i.variant_id, quantity: i.quantity }));
    try { const r = await request("/orders", { method: "POST", body: JSON.stringify(b) }); saveCart([]); let cfg = r.checkout_method.config_json; try { cfg = typeof cfg === "string" ? JSON.parse(cfg) : cfg || {}; } catch {} if (r.checkout_method.code === "whatsapp" && cfg.whatsapp_number) { location.href = `https://wa.me/${cfg.whatsapp_number.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello Uniform Kings, I have placed order ${r.order_number}.`)}`; } else { app.innerHTML = `${header()}<main class="success-page">${icon("circle-check")}<h1>Order received</h1><p>Your order number is <b>${esc(r.order_number)}</b>.</p><p>${esc(r.checkout_method.instructions || "Follow the selected checkout instructions to complete payment.")}</p><a class="btn primary" href="/account">Continue shopping</a></main>${footer()}`; } } catch (x) { toast(x.message, "error"); button.disabled = false; }
  }
  if (form.id === "helper-search") { event.preventDefault(); const q = new FormData(form).get("q"); const result = await request(`/products?q=${encodeURIComponent(q)}`); const target = form.closest(".helper-panel").querySelector(".helper-results"); target.innerHTML = result.length ? result.slice(0, 5).map((p) => `<a href="/product/${p.slug}">${p.image_path ? `<img src="${asset(p.image_path)}" alt="">` : ""}<span>${esc(p.name)}<small>${money(p.price)}</small></span></a>`).join("") : "<small>No matching products yet.</small>"; }
  if (form.id === "forgot-password-form") { event.preventDefault(); await request("/auth/forgot-password", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); toast("If the account exists, the reset link has been sent."); }
  if (form.id === "reset-password-form") { event.preventDefault(); const token = new URLSearchParams(location.search).get("token"); try { await request("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password: new FormData(form).get("password") }) }); toast("Password updated. Please sign in."); go("/login"); } catch (x) { toast(x.message, "error"); } }
  if (form.dataset.adminForm === "category" || form.dataset.adminForm === "school") { event.preventDefault(); const type = form.dataset.adminForm; try { await request(`/admin/${type === "category" ? "categories" : "schools"}`, { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); toast(`${type === "category" ? "Category" : "School"} added.`); render(); } catch (x) { toast(x.message, "error"); } }
  if (form.id === "better-product-form") { event.preventDefault(); const fd = new FormData(form), button = form.querySelector("button"); button.disabled = true; try { const product = await request("/admin/products", { method: "POST", body: JSON.stringify({ name:fd.get("name"), category_id:fd.get("category_id"), school_id:fd.get("school_id"), price:fd.get("price"), compare_price:fd.get("compare_price"), stock:fd.get("stock"), short_description:fd.get("short_description"), description:fd.get("description"), status:fd.get("status"), is_featured:fd.has("is_featured"), is_new:fd.has("is_new") }) }); const sizes = String(fd.get("sizes") || "").split(",").map((x)=>x.trim()).filter(Boolean); const colours = String(fd.get("colours") || "").split(",").map((x)=>x.trim()).filter(Boolean); const variants = (sizes.length ? sizes : [""]).flatMap((size) => (colours.length ? colours : [""]).map((colour) => ({size,colour}))); await request(`/admin/products/${product.id}/variants`, {method:"POST",body:JSON.stringify({variants})}); const images = new FormData(); [...fd.getAll("images")].filter((f)=>f.size).forEach((f)=>images.append("images",f)); images.append("alt_text",fd.get("name")); if ([...images.keys()].filter((k)=>k==="images").length) await request(`/admin/products/${product.id}/images`,{method:"POST",body:images}); toast("Product and options created.");go("/admin/products"); } catch(x){toast(x.message,"error");button.disabled=false;} }
});

function enhanceInputs() {
  document.querySelectorAll('input[name="images"]').forEach((input) => {
    const note=input.closest("label")?.querySelector("small");
    if(note)note.textContent=input.multiple?"Up to 16 images · maximum 2 MB each":"Maximum 2 MB";
  });
  document.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.parentElement?.classList.contains("password-field")) return;
    const wrap = document.createElement("div"); wrap.className = "password-field";
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    const button = document.createElement("button"); button.type = "button"; button.className = "password-toggle"; button.setAttribute("aria-label", "Show password"); button.innerHTML = icon("eye"); wrap.appendChild(button);
  });
  document.querySelectorAll("#better-product-form .form-grid, #edit-product-form .form-grid").forEach((grid) => {
    if (grid.querySelector('[name="gender"]')) return;
    const anchor = grid.querySelector('[name="school_id"]')?.closest("label");
    if (!anchor) return;
    anchor.insertAdjacentHTML("afterend", productMetadataFields(window.__editingProduct || {}));
  });
  document.querySelectorAll("#better-product-form, #edit-product-form").forEach(renderVariantStock);
  if (document.querySelector(".shop-page") && window.__catalogPage) {
    const count=document.querySelector(".shop-title p"); if(count)count.textContent=`${window.__catalogPage.total} product${window.__catalogPage.total===1?"":"s"} available`;
    const grid=document.querySelector(".shop-grid"); if(grid&&!grid.nextElementSibling?.matches(".catalog-pagination,.catalog-count"))grid.insertAdjacentHTML("afterend",window.__catalogPage.html);
  }
  const gallery=document.querySelector(".product-page .gallery");
  if(gallery&&window.__product?.images?.some((image)=>image.license_name||image.credit_text)){
    gallery.insertAdjacentHTML("beforeend",`<details class="image-credits"><summary>Image credits</summary>${window.__product.images.filter((image)=>image.license_name||image.credit_text).map((image)=>`<p>${esc(image.credit_text||"Image contributor")} · ${esc(image.license_name||"Licensed image")}${image.source_url?` · <a href="${esc(image.source_url)}" target="_blank" rel="noopener">Source</a>`:""}</p>`).join("")}</details>`);
  }
  const categoryButtons=[...document.querySelectorAll("[data-edit-category]")];
  categoryButtons.forEach((button)=>{const row=button.closest("tr");row.draggable=true;row.dataset.categoryRow=button.dataset.editCategory;row.title="Drag to change display order";});
  if(categoryButtons.length){const guide=categoryButtons[0].closest(".data-card")?.querySelector(".data-head small");if(guide)guide.textContent+=window.matchMedia("(pointer: coarse)").matches?" · Edit the order number to reorder":" · Drag rows to reorder";}
  if(location.pathname==="/admin/products"&&window.__adminProducts){document.querySelectorAll(".admin-content tbody tr").forEach((row,index)=>{const product=window.__adminProducts[index],cell=row.querySelector("td");if(!product||!cell||cell.querySelector(".admin-product-thumb"))return;cell.insertAdjacentHTML("afterbegin",product.image_path?`<img class="admin-product-thumb" src="${asset(product.image_path)}" alt="${esc(product.name)}">`:`<span class="admin-product-thumb empty-thumb">${icon("shirt")}</span>`);});}
  if(location.pathname==="/admin/products"&&window.__adminProductPage){const {catalog,filters,sp}=window.__adminProductPage,section=document.querySelector(".admin-content .data-card"),small=section?.querySelector(".data-head small");if(small)small.textContent=`${catalog.total} product${catalog.total===1?"":"s"} · showing ${catalog.items.length}`;section?.querySelector(".data-head>label")?.remove();if(section&&!document.querySelector("[data-admin-product-filter]")){section.insertAdjacentHTML("beforebegin",`<form class="admin-product-filters" data-admin-product-filter><label>${icon("magnifying-glass")}<input name="q" value="${esc(sp.get("q")||"")}" placeholder="Search product, category or school"></label><select name="category"><option value="">All categories</option>${filters.categories.map((category)=>`<option value="${esc(category.slug)}" ${sp.get("category")===category.slug?"selected":""}>${esc(category.name)}</option>`).join("")}</select><select name="status"><option value="">All statuses</option>${["active","draft","archived"].map((status)=>`<option value="${status}" ${sp.get("status")===status?"selected":""}>${status[0].toUpperCase()+status.slice(1)}</option>`).join("")}</select><button class="btn primary">Filter</button><a href="/admin/products">Clear</a></form>`);const link=(page)=>{const params=new URLSearchParams(sp);params.set("page",page);return `/admin/products?${params}`;};section.insertAdjacentHTML("afterend",`<nav class="catalog-pagination"><span>Showing ${catalog.total?((catalog.page-1)*catalog.per_page)+1:0}–${Math.min(catalog.page*catalog.per_page,catalog.total)} of ${catalog.total}</span><div>${catalog.page>1?`<a href="${link(catalog.page-1)}">${icon("arrow-left")} Previous</a>`:""}<b>Page ${catalog.page} of ${catalog.pages}</b>${catalog.page<catalog.pages?`<a href="${link(catalog.page+1)}">Next ${icon("arrow-right")}</a>`:""}</div></nav>`);}}
}

let productImageLoopTimer;
function startProductImageLoops() {
  clearInterval(productImageLoopTimer);
  const tracks=[...document.querySelectorAll(".storefront-card .card-image-track")];
  tracks.forEach((track)=>{
    const images=[...track.querySelectorAll("img")];
    images.forEach((image,index)=>image.classList.toggle("is-active",index===0));
    track.dataset.activeImage="0";
  });
  if(!tracks.some((track)=>track.querySelectorAll("img").length>1))return;
  productImageLoopTimer=setInterval(()=>{
    tracks.forEach((track)=>{
      const images=[...track.querySelectorAll("img")];
      if(images.length<2)return;
      const current=Number(track.dataset.activeImage||0),next=(current+1)%images.length;
      images[next].classList.add("is-active");
      requestAnimationFrame(()=>images[current].classList.remove("is-active"));
      track.dataset.activeImage=String(next);
    });
  },3200);
}

document.addEventListener("click", async (event) => {
  const toggle = event.target.closest(".password-toggle");
  if (toggle) { const input=toggle.parentElement.querySelector("input"); const hidden=input.type === "password"; input.type=hidden ? "text" : "password"; toggle.innerHTML=icon(hidden ? "eye-slash" : "eye"); toggle.setAttribute("aria-label", hidden ? "Hide password" : "Show password"); return; }
  const accountLink = event.target.closest(".actions > a:first-child");
  if (accountLink && me) { event.preventDefault(); event.stopImmediatePropagation(); document.querySelector(".quick-account-menu")?.remove(); const box=document.createElement("div"); box.className="quick-account-menu"; const rect=accountLink.getBoundingClientRect(); box.style.top=`${rect.bottom+10}px`; box.style.left=`${Math.max(10,rect.right-210)}px`; box.innerHTML=`<a href="/account">${icon("user")} My account</a><a href="/account?section=orders">${icon("box")} My orders</a><a href="/forgot-password">${icon("key")} Change password</a><button data-quick-logout>${icon("right-from-bracket")} Sign out</button>`; document.body.append(box); return; }
  if (event.target.closest("[data-quick-logout]")) { await request("/auth/logout",{method:"POST"}); me=null; go("/"); }
});

document.addEventListener("submit", async (event) => {
  if (event.target.id !== "helper-search") return;
  event.preventDefault(); event.stopImmediatePropagation();
  const query=String(new FormData(event.target).get("q")||"").trim(), lower=query.toLowerCase(), target=event.target.closest(".helper-panel").querySelector(".helper-results");
  const answers = lower.includes("deliver") ? "Available delivery, school delivery, pickup and collection choices appear at checkout. The available choice can depend on your destination." : lower.includes("return") || lower.includes("exchange") ? "Contact Uniform Kings promptly with your order number. Keep the item unused, clean and in its original condition while the exchange request is reviewed." : lower.includes("size") ? "Open a product and tap its available size and colour boxes. You can select several combinations and each enters the cart separately." : lower.includes("school") ? "Type the school name in the main search. If its uniforms are active, the matching products will be displayed." : lower.includes("pay") || lower.includes("mpesa") ? "Checkout displays only the payment and ordering methods currently enabled by Uniform Kings. Select a method to begin that process." : lower.includes("order") ? "Sign in and open My orders to review your online orders. For further help, contact customer care with the order number." : lower.includes("contact") || lower.includes("phone") || lower.includes("whatsapp") ? `You can contact Uniform Kings through the Contact us link in the footer${config.whatsapp_number ? ` or WhatsApp ${config.whatsapp_number}` : ""}.` : lower.includes("quality") ? "Uniform Kings focuses on practical, clearly described uniform products with real size, colour and stock choices managed by the store." : "";
  if (answers) { target.innerHTML=`<div class="helper-answer">${esc(answers)}</div>`; return; }
  try { const result=await request(`/products?q=${encodeURIComponent(query)}`); target.innerHTML=result.length ? result.slice(0,5).map((p)=>`<a href="/product/${p.slug}">${p.image_path?`<img src="${asset(p.image_path)}" alt="">`:""}<span>${esc(p.name)}<small>${money(p.price)}</small></span></a>`).join("") : '<small>Try asking about delivery, sizes, exchanges, schools or a product name.</small>'; } catch(error){ target.innerHTML='<small>I could not reach the catalogue just now.</small>'; }
});


async function adminProducts() {
  const sp=new URLSearchParams(location.search);
  const [catalog,filters]=await Promise.all([request("/admin/products?"+new URLSearchParams([...sp,["paged","1"]])),request("/filters")]);
  const pageData=Array.isArray(catalog)?{items:catalog.slice(0,25),total:catalog.length,page:1,per_page:25,pages:Math.max(1,Math.ceil(catalog.length/25))}:catalog;
  const products=pageData.items || [];
  window.__adminProducts=products;
  window.__adminProductPage={catalog:pageData,filters,sp};
  return `<div class="admin-shell">${adminSide("products")}<main>${adminTop("Products")}<div class="admin-content"><div class="admin-heading"><div><h1>Products</h1><p>Manage products, images, prices, categories and stock options.</p></div><a class="btn primary" href="/admin/products/new">${icon("plus")} Add product</a></div><section class="data-card"><div class="data-head"><div><h3>Product catalogue</h3><small>${products.length} product${products.length === 1 ? "" : "s"}</small></div><label>${icon("magnifying-glass")}<input data-table-search placeholder="Search products"></label></div><div class="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead><tbody>${products.length ? products.map((p) => `<tr><td><b>${esc(p.name)}</b><small>${esc(p.school_name || "General catalogue")}</small></td><td>${esc(p.category_name || "—")}</td><td>${money(p.price)}</td><td><b>${p.stock}</b></td><td><span class="status ${p.status}">${esc(p.status)}</span></td><td><a class="table-edit" href="/admin/products/${p.id}/edit">${icon("pen")} Edit</a></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty">No products yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminProductEdit(id) {
  const [detail, filters] = await Promise.all([request(`/admin/products/${+id}`), request("/filters")]);
  const p = detail;
  window.__editingProduct = detail;
  const sizes = [...new Set(detail.variants.map((v) => v.size).filter(Boolean))].join(", ");
  const colours = [...new Set(detail.variants.map((v) => v.colour).filter(Boolean))].join(", ");
  window.__deletedProductImages=new Set();
  window.__variantStockSeed = new Map(detail.variants.map((variant) => [variantKey(variant.size, variant.colour), +variant.stock || 0]));
  const images = detail.images.map((image) => `<span class="editable-image" data-product-image-card="${image.id}"><img src="${asset(image.image_path)}" alt="${esc(image.alt_text || p.name)}"><button type="button" data-remove-product-image="${image.id}" aria-label="Remove image">${icon("xmark")}</button></span>`).join("");
  return `<div class="admin-shell">${adminSide("products")}<main>${adminTop("Edit product")}<div class="admin-content"><div class="admin-heading"><div><h1>Edit product</h1><p>Edit every product detail, option, image and the stock for each size and colour.</p></div><a class="btn ghost" href="/admin/products">Back to products</a></div><form id="edit-product-form" data-product-id="${p.id}" class="data-card product-form"><div class="form-grid"><label>Product name<input name="name" value="${esc(p.name)}" required></label><label>Category<select name="category_id"><option value="">General catalogue</option>${filters.categories.map((x) => `<option value="${x.id}" ${+p.category_id === +x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label><label>School<select name="school_id"><option value="">Not school-specific</option>${filters.schools.map((x) => `<option value="${x.id}" ${+p.school_id === +x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label><label>Price (KES)<input name="price" type="number" min="0" step="0.01" value="${p.price}" required></label><label>Previous price<input name="compare_price" type="number" min="0" step="0.01" value="${p.compare_price || ""}"></label><label>Sizes <small>Separate with commas</small><input name="sizes" value="${esc(sizes)}"></label><label>Colours <small>Separate with commas</small><input name="colours" value="${esc(colours)}"></label>${variantStockSection()}<label>Status<select name="status"><option value="active" ${p.status === "active" ? "selected" : ""}>Active</option><option value="draft" ${p.status === "draft" ? "selected" : ""}>Draft</option><option value="archived" ${p.status === "archived" ? "selected" : ""}>Archived</option></select></label><label>Upload more images <small>Select up to 16</small><input name="images" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif"></label>${images ? `<div class="full edit-product-images">${images}</div>` : ""}<label class="full">Short description<textarea name="short_description" maxlength="300">${esc(p.short_description || "")}</textarea></label><label class="full">Full description<textarea name="description">${esc(p.description || "")}</textarea></label><label class="full">SEO title<input name="seo_title" value="${esc(p.seo_title || "")}" maxlength="190"></label><label class="full">SEO description<textarea name="seo_description" maxlength="300">${esc(p.seo_description || "")}</textarea></label><label><input name="is_featured" type="checkbox" ${p.is_featured ? "checked" : ""}> Feature on homepage</label><label><input name="is_new" type="checkbox" ${p.is_new ? "checked" : ""}> Mark as new</label></div><div class="form-actions"><button class="btn primary">Save all changes</button></div></form></div></main></div>`;
}

async function home() {
  const d = await request("/catalog/home");
  const slides = d.heroImages || [];
  return `${header()}<main><section class="landing-hero"><div class="hero-slides">${slides.length ? slides.map((slide, index) => `<a href="/product/${esc(slide.slug)}" class="hero-slide ${index === 0 ? "show" : ""}" style="background-image:linear-gradient(90deg,rgba(4,18,44,.78),rgba(4,18,44,.30)),url('${asset(slide.image_path)}')"></a>`).join("") : '<div class="hero-slide show hero-empty"></div>'}</div><div class="landing-overlay wrap"><div class="landing-brand"><img src="/logo.jpeg" alt="Uniform Kings"><div><b>UNIFORM KINGS</b><span>QUALITY UNIFORMS · PROUD FUTURES</span></div></div><h1>Everything they need.<br><i>One reliable uniform shop.</i></h1><p>Shop schoolwear, shoes, sportswear and professional uniforms with easy size and colour choices.</p><div class="hero-buttons"><a class="btn primary" href="/shop">Shop uniforms ${icon("arrow-right")}</a><a class="btn hero-outline" href="/shop">Find your school ${icon("school")}</a></div></div><div class="hero-dots">${slides.slice(0,5).map((_, index) => `<button aria-label="Show image ${index + 1}" class="${index === 0 ? "active" : ""}" data-hero-dot="${index}"></button>`).join("")}</div></section><section class="mobile-trust wrap"><span>${icon("shield-halved")} Quality</span><span>${icon("truck-fast")} Delivery</span><span>${icon("rotate-left")} Exchanges</span></section><section class="landing-categories wrap"><div class="section-head"><div><span class="eyebrow">Browse by need</span><h2>Shop categories</h2></div><a href="/shop">All products ${icon("arrow-right")}</a></div><div class="category-strip">${d.categories.length ? d.categories.map((c, index) => `<a href="/shop?category=${esc(c.slug)}"><span>${icon(["shirt","shoe-prints","bag-shopping","person-running","user-tie","mitten"][index % 6])}</span><b>${esc(c.name)}</b></a>`).join("") : '<div class="empty wide">Publish a category with active products and it will appear here.</div>'}</div></section><section class="landing-products wrap"><div class="section-head"><div><span class="eyebrow">Top deals & new arrivals</span><h2>Popular products</h2></div><a href="/shop">Shop all ${icon("arrow-right")}</a></div><div class="products product-showcase">${d.products.length ? d.products.map(productCard).join("") : '<div class="empty wide">Products will appear here when the store publishes active stock.</div>'}</div></section></main>${footer()}`;
}

async function polishedHome() {
  const d = await request("/catalog/home"), slides = d.heroImages || [];
  return `${header()}<main><section class="landing-hero"><div class="hero-slides">${slides.length ? slides.map((slide, index) => `<a href="/product/${esc(slide.slug)}" class="hero-slide ${index === 0 ? "show" : ""}" style="background-image:linear-gradient(rgba(4,18,44,.62),rgba(4,18,44,.62)),url('${asset(slide.image_path)}')"></a>`).join("") : '<div class="hero-slide show hero-empty"></div>'}</div><div class="landing-overlay wrap hero-centred"><div class="landing-brand hero-logo-only"><img src="/logo.jpeg" alt="Uniform Kings"></div><h1><i>One reliable uniform shop.</i></h1><p>Shop schoolwear, shoes, sportswear and professional uniforms with easy size and colour choices.</p><div class="hero-buttons"><a class="btn primary" href="/shop">Shop uniforms ${icon("arrow-right")}</a><a class="btn hero-outline" href="/shop">Find your school ${icon("school")}</a></div></div><div class="hero-dots">${slides.slice(0,5).map((_, index) => `<button aria-label="Show image ${index + 1}" class="${index === 0 ? "active" : ""}" data-hero-dot="${index}"></button>`).join("")}</div></section><section class="mobile-trust wrap"><span>${icon("shield-halved")} Quality</span><span>${icon("truck-fast")} Delivery</span><span>${icon("rotate-left")} Exchanges</span></section><section class="landing-products wrap"><div class="section-head"><div><span class="eyebrow">Top deals & new arrivals</span><h2>Popular products</h2></div><a href="/shop">Shop all ${icon("arrow-right")}</a></div><div class="products product-showcase">${d.products.length ? d.products.map(productCard).join("") : '<div class="empty wide">Products will appear here when the store publishes active stock.</div>'}</div></section></main>${footer()}`;
}

async function managedHome() {
  const homeRequest = initialHomeRequest;
  initialHomeRequest = null;
  let cachedHome = null;
  try { const cached=JSON.parse(localStorage.getItem("uk-home-cache") || "null"); if (cached && Date.now()-cached.savedAt < 300000) cachedHome=cached.data; } catch {}
  const freshRequest = homeRequest || request("/catalog/home");
  const d = cachedHome || await freshRequest;
  if (cachedHome) freshRequest.then((data) => localStorage.setItem("uk-home-cache", JSON.stringify({ savedAt:Date.now(), data }))).catch(() => {});
  else { try { localStorage.setItem("uk-home-cache", JSON.stringify({ savedAt:Date.now(), data:d })); } catch {} }
  const slides = d.heroImages || [];
  setSeo({
    title: "Uniform Kings Kenya | School Uniforms, Shoes & Workwear",
    description: "Shop quality school uniforms, school shoes, sweaters, shirts, trousers, tracksuits, sportswear and corporate uniforms with delivery in Kenya.",
    path: "/",
    image: slides[0]?.image_path ? asset(slides[0].image_path) : "/logo.jpeg",
    schema: { "@context":"https://schema.org", "@graph":[
      { "@type":"Organization", "@id":`${SITE_URL}/#organization`, name:"Uniform Kings", url:SITE_URL, logo:`${SITE_URL}/logo.jpeg`, contactPoint:numberForSchema() },
      { "@type":"WebSite", "@id":`${SITE_URL}/#website`, url:SITE_URL, name:"Uniform Kings", potentialAction:{ "@type":"SearchAction", target:`${SITE_URL}/shop?q={search_term_string}`, "query-input":"required name=search_term_string" } }
    ] },
  });
  const heroSlides = slides.length ? slides.map((slide, index) => `<div class="hero-slide ${index === 0 ? "show" : ""}"><picture>${slide.mobile_image_path ? `<source media="(max-width: 760px)" srcset="${asset(slide.mobile_image_path)}">` : ""}<img ${index ? 'loading="lazy"' : 'fetchpriority="high"'} src="${asset(slide.image_path)}" alt="${esc(slide.alt_text || "Uniform Kings")}"></picture></div>`).join("") : '<div class="hero-slide show hero-empty"></div>';
  const categorySections = d.categories.map((category) => ({ ...category, products:d.products.filter((product) => +product.category_id === +category.id) })).filter((category) => category.products.length).map((category) => `<section class="home-category"><div class="wrap"><div class="category-row-head"><h2>${esc(category.name)}</h2><a href="/shop?category=${esc(category.slug)}">Shop ${esc(category.name)} ${icon("arrow-right")}</a></div><div class="category-product-grid">${category.products.slice(0,50).map(productCard).join("")}</div></div></section>`).join("");
  return `${header()}<main><section class="landing-hero managed-hero"><div class="hero-slides">${heroSlides}</div><div class="landing-overlay wrap hero-centred"><div class="landing-brand hero-logo-only"><img src="/logo.jpeg" alt="Uniform Kings"></div><h1><i>One reliable uniform shop.</i></h1><p>Quality schoolwear, shoes, sportswear and professional uniforms—easy to find, size and order.</p><div class="hero-buttons"><a class="btn primary" href="/shop">Shop uniforms ${icon("arrow-right")}</a><a class="btn hero-outline" href="/shop">Find your school ${icon("school")}</a></div></div><div class="hero-dots">${slides.slice(0, 5).map((_, index) => `<button aria-label="Show image ${index + 1}" class="${index === 0 ? "active" : ""}" data-hero-dot="${index}"></button>`).join("")}</div></section><section class="mobile-trust wrap"><span>${icon("shield-halved")} Quality</span><span>${icon("truck-fast")} Delivery</span><span>${icon("rotate-left")} Exchanges</span></section><section class="shop-intro wrap"><div><span class="eyebrow">Explore the catalogue</span><h2>Shop every collection</h2><p>Browse our active uniform ranges below. Scroll across each collection to see more.</p></div><a class="btn ghost" href="/shop">View all products</a></section>${categorySections || '<section class="wrap"><div class="empty wide">Products will appear here when active categories are stocked.</div></section>'}</main>${footer()}`;
}

let heroTimer;
function startHeroSlides() {
  clearInterval(heroTimer);
  const slides = [...document.querySelectorAll(".hero-slide")], dots = [...document.querySelectorAll("[data-hero-dot]")];
  if (slides.length < 2) return;
  let current = 0; const show = (next) => { slides[current]?.classList.remove("show"); dots[current]?.classList.remove("active"); current = next % slides.length; slides[current]?.classList.add("show"); dots[current]?.classList.add("active"); };
  dots.forEach((dot) => dot.addEventListener("click", () => { show(+dot.dataset.heroDot); clearInterval(heroTimer); }));
  heroTimer = setInterval(() => show(current + 1), 5200);
}

document.addEventListener("change", (event) => {
  if (event.target.name === "default-checkout" && event.target.checked)
    document.querySelectorAll('[name="default-checkout"]').forEach((input) => { if (input !== event.target) input.checked = false; });
  if (event.target.name === "checkout_method") { const b=document.querySelector("#checkout-start"); if(b)b.textContent=`Continue with ${event.target.dataset.methodName}`; }
  if (event.target.name === "is_enabled") { const f=event.target.closest("form[data-method]"); const d=f.querySelector('[name="default-checkout"]'); d.disabled=!event.target.checked; if(!event.target.checked)d.checked=false; }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.matches("form[data-method]")) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const button = form.querySelector(".btn.primary");
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving…';
  const data = Object.fromEntries(new FormData(form));
  data.is_enabled = form.querySelector('[name="is_enabled"]').checked;
  data.is_default = form.querySelector('[name="default-checkout"]').checked;
  data.config = { whatsapp_number: data.whatsapp_number || "" };
  try {
    await request(`/admin/checkout/${form.dataset.method}`, { method: "PATCH", body: JSON.stringify(data) });
    button.innerHTML = `${icon("circle-check")} Saved`;
    toast("Checkout option saved.");
    setTimeout(render, 650);
  } catch (error) {
    toast(error.message, "error");
    button.disabled = false;
    button.innerHTML = original;
  }
}, true);

document.addEventListener("submit", async (event) => {
  if (event.target.id !== "hero-image-form") return;
  event.preventDefault(); event.stopImmediatePropagation();
  const button = event.target.querySelector("button");
  button.disabled = true; button.innerHTML = `${icon("spinner")} Uploading…`;
  try { await request("/admin/hero-images", { method: "POST", body: new FormData(event.target) }); toast("Hero image uploaded."); render(); }
  catch (error) { toast(error.message, "error"); button.disabled = false; button.innerHTML = `${icon("upload")} Upload hero image`; }
}, true);

document.addEventListener("click", async (event) => {
  const heroToggle = event.target.closest("[data-hero-toggle]");
  if (heroToggle) { event.preventDefault(); event.stopImmediatePropagation(); await request(`/admin/hero-images/${heroToggle.dataset.heroToggle}`, { method: "PATCH", body: JSON.stringify({ is_active: +heroToggle.dataset.active }) }); toast("Hero visibility updated."); render(); return; }
  const heroDelete = event.target.closest("[data-hero-delete]");
  if (heroDelete) { event.preventDefault(); event.stopImmediatePropagation(); if (!confirm("Delete this hero image?")) return; await request(`/admin/hero-images/${heroDelete.dataset.heroDelete}`, { method: "DELETE" }); toast("Hero image deleted."); render(); }
}, true);

document.addEventListener("click", async (event) => {
  const account = event.target.closest(".actions > a:first-child");
  if (!account || !me) return;
  event.preventDefault(); event.stopImmediatePropagation();
  document.querySelector(".quick-account-menu")?.remove();
  const rect = account.getBoundingClientRect(), menu = document.createElement("div");
  menu.className = "quick-account-menu"; menu.style.top = `${rect.bottom + 10}px`; menu.style.left = `${Math.max(10, rect.right - 210)}px`;
  menu.innerHTML = `<a href="/account">${icon("user")} My account</a><a href="/account?section=orders">${icon("box")} My orders</a><a href="/forgot-password">${icon("key")} Change password</a><button data-quick-logout>${icon("right-from-bracket")} Sign out</button>`;
  document.body.append(menu);
}, true);

document.addEventListener("click", (event) => {
  const menu = document.querySelector(".quick-account-menu");
  if (!menu) return;
  if (menu.contains(event.target) || event.target.closest(".actions > a:first-child")) return;
  menu.remove();
}, true);

document.addEventListener("click", async (event) => {
  const share = event.target.closest("[data-share]");
  if (!share) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  try {
    if (navigator.share) await navigator.share({ title: document.title, url: location.href });
    else { await navigator.clipboard.writeText(location.href); toast("Product link copied."); }
  } catch (error) {
    if (error.name !== "AbortError") toast("Unable to share this product.", "error");
  }
}, true);
async function legacyCheckout() {
  const c = getCart();
  if (!c.length) {
    go("/cart");
    return "";
  }
  const methods = await request("/checkout/methods");
  return `${header()}<main class="wrap checkout"><div class="crumb">Cart / Checkout</div><div class="checkout-head"><span>${icon("lock")} Secure checkout</span><h1>Complete your order</h1></div>${methods.length ? `<form id="checkout-form"><section><h2><b>1</b> Contact information</h2><div class="form-grid"><label>Full name<input name="name" required value="${esc(me?.name || "")}"></label><label>Email address<input name="email" type="email" required value="${esc(me?.email || "")}"></label><label>Phone number<input name="phone" required placeholder="e.g. 0712 345 678"></label></div><h2><b>2</b> Delivery information</h2><div class="form-grid"><label>Delivery method<select name="delivery_method" required><option value="">Choose one</option><option>Home delivery</option><option>Shop pickup</option><option>School delivery</option><option>Pickup point</option></select></label><label class="full">Delivery address or pickup details<textarea name="address" required></textarea></label></div><h2><b>3</b> Checkout option</h2><div class="methods">${methods.map((m, i) => `<label><input type="radio" name="checkout_method" value="${m.code}" ${i === 0 ? "checked" : ""}><span>${icon(m.code === "whatsapp" ? "comment-dots" : "wallet")}<b>${esc(m.name)}</b><small>${esc(m.instructions || "")}</small></span></label>`).join("")}</div></section><aside class="summary"><h2>Your order</h2>${c.map((i) => `<div><span>${esc(i.name)} × ${i.quantity}</span><b>${money(i.price * i.quantity)}</b></div>`).join("")}<hr><div class="total"><span>Total</span><b>${money(totalCart())}</b></div><button class="btn primary">Place order securely</button><small>By placing your order, you agree to our terms and privacy policy.</small></aside></form>` : `<div class="empty wide">Checkout is temporarily unavailable because the store has not enabled a payment or ordering method yet.</div>`}</main>${footer()}`;
}
function authPage(mode) {
  const reg = mode === "register";
  return `${header()}<main class="auth-page"><section><a class="brand" href="/"><img src="/logo.jpeg"><span><b>UNIFORM</b><em>KINGS</em></span></a><span class="eyebrow">${reg ? "Join Uniform Kings" : "Welcome back"}</span><h1>${reg ? "Create your account" : "Sign in to your account"}</h1><p>${reg ? "Save time at checkout and keep your orders in one place." : "View orders and enjoy a faster checkout."}</p><form id="auth-form">${reg ? '<label>Full name<input name="name" required autocomplete="name"></label>' : ""}<label>Email address<input type="email" name="email" required autocomplete="email"></label><label>Password<input type="password" name="password" minlength="8" required autocomplete="current-password"></label><button class="btn primary">${reg ? "Create account" : "Sign in"} <i class="fa-solid fa-arrow-right"></i></button></form><small>${reg ? 'Already have an account? <a href="/login">Sign in</a>' : 'New to Uniform Kings? <a href="/register">Create an account</a>'}</small></section><aside><img src="/logo.jpeg" alt=""><h2>Quality uniforms.<br>Simple ordering.</h2></aside></main>${footer()}`;
}
async function legacyAccount() {
  if (!me) return authPage("login");
  const orders = await request("/account/orders");
  return `${header()}<main class="wrap account"><aside><div class="avatar">${esc(me.name[0])}</div><h3>${esc(me.name)}</h3><span>${esc(me.email)}</span><a class="active">${icon("box")} My orders</a><button id="logout">${icon("right-from-bracket")} Sign out</button></aside><section><span class="eyebrow">Customer account</span><h1>My orders</h1>${orders.length ? `<div class="table-wrap"><table><thead><tr><th>Order</th><th>Date</th><th>Status</th><th>Total</th></tr></thead><tbody>${orders.map((o) => `<tr><td><b>${esc(o.order_number)}</b></td><td>${new Date(o.created_at).toLocaleDateString()}</td><td><span class="status">${esc(o.status.replaceAll("_", " "))}</span></td><td>${money(o.total)}</td></tr>`).join("")}</tbody></table></div>` : '<div class="empty">You have not placed an order yet.</div>'}</section></main>${footer()}`;
}
const legacyAdminSide = (active) =>
  `<aside class="admin-side"><a class="admin-brand" href="/admin"><img src="/logo.jpeg"><span><b>Uniform Kings</b><small>Administration</small></span></a><small>OVERVIEW</small><a class="${active === "dashboard" ? "active" : ""}" href="/admin">${icon("chart-pie")} Dashboard</a><small>COMMERCE</small><a class="${active === "products" ? "active" : ""}" href="/admin/products">${icon("shirt")} Products</a><a class="${active === "orders" ? "active" : ""}" href="/admin/orders">${icon("box")} Orders</a><a href="/admin">${icon("warehouse")} Inventory</a><a href="/admin">${icon("users")} Customers</a><a href="/admin">${icon("school")} Schools</a><small>CONFIGURATION</small><a class="${active === "checkout" ? "active" : ""}" href="/admin/checkout">${icon("credit-card")} Checkout options</a><a href="/admin">${icon("gear")} Settings</a></aside>`;
const adminTop = (title) =>
  `<header class="admin-top"><button class="admin-menu">${icon("bars")}</button><div><small>Uniform Kings /</small><b>${title}</b></div><div><button>${icon("bell")}</button><span class="avatar">A</span><span><b>Administration</b><small>Store management</small></span><button id="logout" class="admin-signout" title="Sign out">${icon("right-from-bracket")}</button></div></header>`;
function adminTable(title, data, type) {
  const product = type === "products";
  return `<section class="data-card"><div class="data-head"><div><h3>${title}</h3><small>${data.length} record${data.length === 1 ? "" : "s"}</small></div><label>${icon("magnifying-glass")}<input data-table-search placeholder="Search records"></label></div><div class="table-wrap"><table><thead><tr>${product ? "<th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th>" : "<th>Order</th><th>Customer</th><th>Date</th><th>Total</th><th>Payment</th><th>Status</th>"}</tr></thead><tbody>${data.map((x) => (product ? `<tr><td><b>${esc(x.name)}</b><small>${esc(x.school_name || "General catalogue")}</small></td><td>${esc(x.sku)}</td><td>${esc(x.category_name || "—")}</td><td>${money(x.price)}</td><td><b>${x.stock}</b></td><td><span class="status ${x.status}">${esc(x.status)}</span></td></tr>` : `<tr><td><b>${esc(x.order_number)}</b></td><td>${esc(x.customer_name)}<small>${esc(x.phone)}</small></td><td>${new Date(x.created_at).toLocaleDateString()}</td><td>${money(x.total)}</td><td><span class="status ${x.payment_status}">${esc(x.payment_status)}</span></td><td><span class="status">${esc(x.status.replaceAll("_", " "))}</span></td></tr>`)).join("") || `<tr><td colspan="6"><div class="empty">No records yet.</div></td></tr>`}</tbody></table></div></section>`;
}
async function legacyAdminProducts() {
  const data = await request("/admin/products");
  return `<div class="admin-shell">${adminSide("products")}<main>${adminTop("Products")}<div class="admin-content"><div class="admin-heading"><div><h1>Products</h1><p>Manage catalogue items, prices and stock.</p></div><button class="btn primary" id="new-product">${icon("plus")} Add product</button></div>${adminTable("Product catalogue", data, "products")}</div></main></div>`;
}
async function legacyAdminProductNew() {
  const filters = await request("/filters");
  return `<div class="admin-shell">${adminSide("products")}<main>${adminTop("Add product")}<div class="admin-content"><div class="admin-heading"><div><h1>Add product</h1><p>Create a product, its first stock option and image.</p></div><a class="btn ghost" href="/admin/products">Cancel</a></div><form id="product-form" class="data-card product-form"><div class="form-grid"><label>Product name<input name="name" required maxlength="190"></label><label>Product code / base SKU<input name="sku" required maxlength="80"></label><label>Category<select name="category_id"><option value="">General catalogue</option>${filters.categories.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label><label>School (optional)<select name="school_id"><option value="">Not school-specific</option>${filters.schools.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label><label>Price (KES)<input name="price" type="number" min="0" step="0.01" required></label><label>Previous price (optional)<input name="compare_price" type="number" min="0" step="0.01"></label><label class="full">Short description<textarea name="short_description" maxlength="300"></textarea></label><label class="full">Full description<textarea name="description"></textarea></label><label>First size<input name="size" placeholder="e.g. Age 9-10"></label><label>First colour<input name="colour" placeholder="e.g. Navy"></label><label>Variant SKU<input name="variant_sku" required maxlength="100"></label><label>Opening stock<input name="stock" type="number" min="0" value="0" required></label><label>Product image<input name="images" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label><label>Status<select name="status"><option value="active">Active</option><option value="draft">Draft</option></select></label><label><input name="is_featured" type="checkbox"> Feature on homepage</label><label><input name="is_new" type="checkbox"> Mark as new</label></div><div class="form-actions"><button class="btn primary">Save product</button></div></form></div></main></div>`;
}
async function adminOrders() {
  const data = await request("/admin/orders");
  return `<div class="admin-shell">${adminSide("orders")}<main>${adminTop("Orders")}<div class="admin-content"><div class="admin-heading"><div><h1>Orders</h1><p>Track payment and fulfilment from one place.</p></div></div>${adminTable("All orders", data, "orders")}</div></main></div>`;
}

async function betterAdminOrders() {
  const data = await request("/admin/orders");
  const rowsHtml = data.map((order) => `<tr><td><b>${esc(order.order_number)}</b><small>${esc(order.customer_name)}</small></td><td><a class="order-customer-link" href="/admin/receipt/${order.id}">${esc(order.customer_name)} ${icon("arrow-up-right-from-square")}</a><small>${esc(order.phone || "No phone")}</small></td><td>${new Date(order.created_at).toLocaleDateString("en-KE")}</td><td>${money(order.total)}</td><td><span class="status ${order.payment_status}">${esc(order.payment_status)}</span></td><td><span class="status">${esc(order.status.replaceAll("_", " "))}</span></td></tr>`).join("");
  return `<div class="admin-shell">${adminSide("orders")}<main>${adminTop("Orders")}<div class="admin-content"><div class="admin-heading"><div><h1>Orders</h1><p>Search customers, review details, update open orders, print and download documents.</p></div></div><section class="data-card"><div class="data-head"><div><h3>All orders</h3><small>${data.length} order${data.length === 1 ? "" : "s"}</small></div><label>${icon("magnifying-glass")}<input data-table-search placeholder="Customer, phone or order number"></label></div><div class="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="6"><div class="empty">No orders yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}
async function legacyAdminCheckout() {
  const data = await request("/admin/checkout");
  return `<div class="admin-shell">${adminSide("checkout")}<main>${adminTop("Checkout options")}<div class="admin-content"><div class="admin-heading"><div><h1>Checkout options</h1><p>Only enabled methods are offered to customers.</p></div></div><div class="checkout-admin">${data
    .map((m) => {
      let cfg = {};
      try {
        cfg =
          typeof m.config_json === "string"
            ? JSON.parse(m.config_json)
            : m.config_json || {};
      } catch {}
      return `<form data-method="${m.id}"><div class="method-icon">${icon(m.code === "whatsapp" ? "comment-dots" : "credit-card")}</div><div class="method-fields"><label class="switch"><input type="checkbox" name="is_enabled" ${m.is_enabled ? "checked" : ""}><span></span><b>${m.is_enabled ? "Enabled" : "Disabled"}</b></label><label>Display name<input name="name" value="${esc(m.name)}" required></label><label>Customer instructions<textarea name="instructions">${esc(m.instructions || "")}</textarea></label>${m.code === "whatsapp" ? `<label>WhatsApp number<input name="whatsapp_number" value="${esc(cfg.whatsapp_number || "")}" placeholder="2547…"></label>` : ""}</div><button class="btn primary">Save changes</button></form>`;
    })
    .join("")}</div></div></main></div>`;
}
async function legacyRender() {
  window.scrollTo(0, 0);
  const path = location.pathname;
  try {
    if (path === "/") app.innerHTML = await home();
    else if (path === "/shop") app.innerHTML = await shop();
    else if (path.startsWith("/product/"))
      app.innerHTML = await product(decodeURIComponent(path.split("/").pop()));
    else if (path === "/cart") app.innerHTML = cartPage();
    else if (path === "/checkout") app.innerHTML = await checkout();
    else if (path === "/login") app.innerHTML = authPage("login");
    else if (path === "/register") app.innerHTML = authPage("register");
    else if (path === "/account") app.innerHTML = await account();
    else if (path === "/admin") app.innerHTML = await adminDashboard();
    else if (path === "/admin/products") app.innerHTML = await adminProducts();
    else if (path === "/admin/products/new")
      app.innerHTML = await adminProductNew();
    else if (path === "/admin/orders") app.innerHTML = await adminOrders();
    else if (path === "/admin/checkout") app.innerHTML = await adminCheckout();
    else
      app.innerHTML = `${header()}<main class="not-found"><h1>404</h1><p>We could not find that page.</p><a class="btn primary" href="/">Go home</a></main>${footer()}`;
    bind();
    if (path === "/admin" && document.querySelector("#sales-chart")) {
      const d = window.__dashboard;
      new Chart(document.querySelector("#sales-chart"), {
        type: "line",
        data: {
          labels: d.sales.map((x) =>
            new Date(x.day).toLocaleDateString("en-KE", {
              month: "short",
              day: "numeric",
            }),
          ),
          datasets: [
            {
              data: d.sales.map((x) => x.total),
              borderColor: "#c9972d",
              backgroundColor: "rgba(201,151,45,.12)",
              fill: true,
              tension: 0.35,
            },
          ],
        },
        options: {
          plugins: { legend: { display: false } },
          scales: {
            y: { beginAtZero: true, grid: { color: "#edf0f5" } },
            x: { grid: { display: false } },
          },
          responsive: true,
          maintainAspectRatio: false,
        },
      });
    }
  } catch (e) {
    app.innerHTML = `${header()}<main class="not-found"><h1>This page could not load</h1><p>Please check your connection and try again.</p><button class="btn primary" onclick="location.reload()">Try again</button></main>${footer()}`;
  }
}
function bind() {
  const collectionLabel = document.querySelector(".shop-intro .eyebrow");
  if (collectionLabel) collectionLabel.textContent = "Explore the collection";
  const collectionLink = document.querySelector(".shop-intro > a");
  if (collectionLink) collectionLink.innerHTML = `View all collections ${icon("arrow-right")}`;
  const trustTargets = ["/about#quality", "/delivery", "/returns"];
  document.querySelectorAll(".mobile-trust > span").forEach((item, index) => {
    const link = document.createElement("a"); link.href = trustTargets[index]; link.innerHTML = item.innerHTML; item.replaceWith(link);
  });
  document.querySelectorAll('a[href^="/"]').forEach(
    (a) =>
      (a.onclick = (e) => {
        if (!e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          go(a.getAttribute("href"));
        }
      }),
  );
  document
    .querySelector(".menu")
    ?.addEventListener("click", () => document.body.classList.add("menu-open"));
  document
    .querySelector(".drawer-close")
    ?.addEventListener("click", () =>
      document.body.classList.remove("menu-open"),
    );
  document
    .querySelector(".scrim")
    ?.addEventListener("click", () =>
      document.body.classList.remove("menu-open"),
    );
  document.querySelector("#add-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = +new FormData(e.target).get("variant"),
      qty = +new FormData(e.target).get("quantity"),
      p = window.__product;
    if (!id) return toast("Please select a size and colour.", "error");
    const variant = p.variants.find((v) => v.id === id);
    addCart(p, variant, Math.max(1, qty));
    toast("Added to your cart.");
    go("/cart");
  });
  document.querySelectorAll("[data-qty]").forEach(
    (b) =>
      (b.onclick = () => {
        const c = getCart(),
          i = c.find((x) => x.variant_id === +b.dataset.id);
        i.quantity = Math.max(
          1,
          Math.min(i.stock, i.quantity + +b.dataset.qty),
        );
        saveCart(c);
        render();
      }),
  );
  document.querySelectorAll("[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        saveCart(getCart().filter((x) => x.variant_id !== +b.dataset.remove));
        render();
      }),
  );
  document
    .querySelector("[data-share]")
    ?.addEventListener("click", async () => {
      try {
        await navigator.share({ title: document.title, url: location.href });
      } catch {
        await navigator.clipboard.writeText(location.href);
        toast("Product link copied.");
      }
    });
  document
    .querySelector("#auth-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const button = e.target.querySelector("button");
      const original = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `${icon("spinner")} ${location.pathname === "/register" ? "Creating account…" : "Signing in…"}`;
      const b = Object.fromEntries(new FormData(e.target));
      try {
        me = await request(
          location.pathname === "/register" ? "/auth/register" : "/auth/login",
          { method: "POST", body: JSON.stringify(b) },
        );
        go(me.role === "customer" ? "/account" : "/admin");
      } catch (x) {
        toast(x.message, "error");
        button.disabled = false;
        button.innerHTML = original;
      }
    });
  document.querySelector("#logout")?.addEventListener("click", async () => {
    await request("/auth/logout", { method: "POST" });
    me = null;
    go("/");
  });
  document.querySelector("#new-product")?.addEventListener("click", () =>
    go("/admin/products/new"),
  );
  document
    .querySelector("#product-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target,
        fd = new FormData(form),
        button = form.querySelector("button");
      button.disabled = true;
      button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
      try {
        const product = await request("/admin/products", {
          method: "POST",
          body: JSON.stringify({
            name: fd.get("name"),
            sku: fd.get("sku"),
            category_id: fd.get("category_id"),
            school_id: fd.get("school_id"),
            price: fd.get("price"),
            compare_price: fd.get("compare_price"),
            short_description: fd.get("short_description"),
            description: fd.get("description"),
            status: fd.get("status"),
            is_featured: fd.has("is_featured"),
            is_new: fd.has("is_new"),
          }),
        });
        await request(`/admin/products/${product.id}/variants`, {
          method: "POST",
          body: JSON.stringify({
            size: fd.get("size"), colour: fd.get("colour"),
            sku: fd.get("variant_sku"), stock: fd.get("stock"),
          }),
        });
        const file = fd.get("images");
        if (file?.size) {
          const images = new FormData();
          images.append("images", file);
          images.append("alt_text", fd.get("name"));
          await request(`/admin/products/${product.id}/images`, {
            method: "POST", body: images,
          });
        }
        toast("Product created successfully.");
        go("/admin/products");
      } catch (x) {
        toast(x.message, "error");
        button.disabled = false;
        button.textContent = "Save product";
      }
    });
  document
    .querySelector("#checkout-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector(
        'button[type="submit"],button:not([type])',
      );
      btn.disabled = true;
      btn.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin"></i> Placing order…';
      try {
        const b = Object.fromEntries(new FormData(e.target));
        b.items = getCart().map((i) => ({
          variant_id: i.variant_id,
          quantity: i.quantity,
        }));
        const r = await request("/orders", {
          method: "POST",
          body: JSON.stringify(b),
        });
        saveCart([]);
        if (r.checkout_method.code === "whatsapp") {
          let cfg = r.checkout_method.config_json;
          try {
            cfg = typeof cfg === "string" ? JSON.parse(cfg) : cfg || {};
          } catch {}
          const n = cfg.whatsapp_number || config.whatsapp_number;
          if (n)
            location.href = `https://wa.me/${n.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello Uniform Kings, I have placed order ${r.order_number}.`)}`;
        } else {
          app.innerHTML = `${header()}<main class="success-page">${icon("circle-check")}<h1>Order received</h1><p>Your order number is <b>${esc(r.order_number)}</b>.</p><a class="btn primary" href="/account">View my orders</a></main>${footer()}`;
        }
      } catch (x) {
        toast(x.message, "error");
        btn.disabled = false;
        btn.textContent = "Place order securely";
      }
    });
  document.querySelectorAll("[data-method]").forEach(
    (f) =>
      (f.onsubmit = async (e) => {
        e.preventDefault();
        const b = Object.fromEntries(new FormData(f));
        b.is_enabled = !!f.querySelector("[name=is_enabled]").checked;
        b.config = { whatsapp_number: b.whatsapp_number || "" };
        try {
          await request("/admin/checkout/" + f.dataset.method, {
            method: "PATCH",
            body: JSON.stringify(b),
          });
          toast("Checkout option saved.");
          render();
        } catch (x) {
          toast(x.message, "error");
        }
      }),
  );
  document
    .querySelector("[data-table-search]")
    ?.addEventListener("input", (e) =>
      document
        .querySelectorAll("tbody tr")
        .forEach(
          (r) =>
            (r.hidden = !r.textContent
              .toLowerCase()
              .includes(e.target.value.toLowerCase())),
        ),
    );
  window.addEventListener(
    "cartchange",
    () =>
      document
        .querySelectorAll(".cart-count")
        .forEach((x) => (x.textContent = countCart())),
    { once: true },
  );
}
window.addEventListener("popstate", render);
render();

/* Selling-flow upgrades */
function hardcodedHeader() {
  const accountLink = me ? (me.role === "customer" ? "/account" : "/admin") : "/login";
  return `<header class="top"><div class="mini"><div>Quality uniforms. Confident futures.</div><div><a href="tel:${esc(config.contact_phone || "")}">Help & support</a></div></div><div class="head wrap"><button class="menu" aria-label="Open menu">${icon("bars")}</button><a class="brand" href="/"><img src="/logo.jpeg" alt="Uniform Kings"><span><b>UNIFORM KINGS</b><em>QUALITY UNIFORMS · PROUD FUTURES</em></span></a><form class="search" action="/shop"><input name="q" placeholder="Search uniforms or school" aria-label="Search"><button>${icon("magnifying-glass")}<span>Search</span></button></form><nav class="actions"><a href="${accountLink}">${icon("user")}<small>${me ? esc(me.name.split(" ")[0]) : "Sign in"}</small></a><a href="/cart">${icon("bag-shopping")}<small>Cart</small><b class="cart-count">${countCart()}</b></a></nav></div><nav class="nav"><div class="wrap"><a href="/">Home</a><a href="/shop">Shop all</a><a href="/shop?category=school-uniforms">School uniforms</a><a href="/shop?category=corporate-uniforms">Corporate</a><a href="/shop?category=sportswear">Sportswear</a><a href="/shop?category=shoes">Shoes</a><a href="/shop?category=accessories">Accessories</a><a href="/shop">Offers</a></div></nav></header><aside class="drawer"><button class="drawer-close">${icon("xmark")}</button><a href="/">Home</a><a href="/shop">Shop all uniforms</a><a href="/shop">Find a school</a>${me ? `<a href="${accountLink}">My account</a><a href="/account?section=orders">My orders</a><form id="drawer-logout"><button>Sign out</button></form>` : `<a href="/login">Sign in</a><a href="/register">Create account</a>`}<a href="/cart">My cart (${countCart()})</a></aside><div class="scrim"></div>`;
}


function numberForSchema() {
  const telephone = String(config.contact_phone || config.whatsapp_number || "").trim();
  return telephone ? { "@type":"ContactPoint", telephone, contactType:"customer service", areaServed:"KE", availableLanguage:["English","Swahili"] } : undefined;
}
function setSeo({ title, description, path = location.pathname + location.search, image = "/logo.jpeg", type = "website", schema = null, robots = "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1" }) {
  document.title = title;
  const absoluteImage = image.startsWith("http") ? image : `${SITE_URL}${image}`;
  const canonicalUrl = `${SITE_URL}${path}`;
  const meta = (selector, attribute, name, content) => {
    let element = document.head.querySelector(selector);
    if (!element) { element = document.createElement("meta"); element.setAttribute(attribute, name); document.head.append(element); }
    element.content = content;
  };
  meta('meta[name="description"]', "name", "description", description);
  meta('meta[name="robots"]', "name", "robots", robots);
  [["og:title",title],["og:description",description],["og:url",canonicalUrl],["og:image",absoluteImage],["og:type",type],["og:site_name","Uniform Kings"],["og:locale","en_KE"],["twitter:card","summary_large_image"],["twitter:title",title],["twitter:description",description],["twitter:image",absoluteImage]].forEach(([name,content]) => meta(`meta[property="${name}"],meta[name="${name}"]`, name.startsWith("twitter:") ? "name" : "property", name, content));
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement("link"); canonical.rel = "canonical"; document.head.append(canonical); }
  canonical.href = canonicalUrl;
  document.querySelector("#page-schema")?.remove();
  if (schema) { const script=document.createElement("script"); script.id="page-schema"; script.type="application/ld+json"; script.textContent=JSON.stringify(schema); document.head.append(script); }
}



async function legacyNewHome() {
  const d = await request("/catalog/home");
  const hero = d.products.find((p) => p.image_path) || null;
  const heroStyle = hero ? `style="--hero-image:url('${asset(hero.image_path)}')"` : "";
  return `${header()}<main><section class="hero hero-photo" ${heroStyle}><div class="wrap hero-grid"><div class="hero-copy"><span class="eyebrow">Uniforms made simple</span><h1>Dress smart.<br><i>Learn confidently.</i></h1><p>Quality school, corporate and institutional uniforms in the correct colours, sizes and designs.</p><div class="hero-buttons"><a class="btn primary" href="/shop">Shop uniforms ${icon("arrow-right")}</a><a class="btn ghost" href="/shop">Find your school</a></div><div class="trust"><span>${icon("shield-halved")} Quality checked</span><span>${icon("truck-fast")} Countrywide delivery</span><span>${icon("rotate-left")} Easy exchanges</span></div></div><div class="hero-art"><div class="crest"><img src="/logo.jpeg" alt="Uniform Kings"></div>${hero ? `<a class="hero-product-promo" href="/product/${esc(hero.slug)}"><img src="${asset(hero.image_path)}" alt="${esc(hero.name)}"><span>Shop ${esc(hero.name)} ${icon("arrow-right")}</span></a>` : ""}</div></div></section><section class="school-finder wrap"><div><span class="eyebrow">Quick school finder</span><h2>Find the right uniform, faster.</h2></div><form action="/shop"><div>${icon("school")}<input name="q" placeholder="Type a school name"></div><button class="btn primary">Find uniforms</button></form></section><section class="section wrap"><div class="section-head"><div><span class="eyebrow">Browse the range</span><h2>Shop by category</h2></div><a href="/shop">View all ${icon("arrow-right")}</a></div><div class="categories">${d.categories.length ? d.categories.map((c, i) => `<a href="/shop?category=${esc(c.slug)}"><span>${icon(["shirt", "person-running", "shoe-prints", "bag-shopping", "user-tie", "mitten"][i % 6])}</span><b>${esc(c.name)}</b><small>${esc(c.description || "Shop collection")}</small></a>`).join("") : '<div class="empty wide">Categories will appear here as soon as the store team publishes them.</div>'}</div></section><section class="section products-section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">Selected for you</span><h2>Popular right now</h2></div><a href="/shop">Shop all ${icon("arrow-right")}</a></div><div class="products">${d.products.length ? d.products.map(productCard).join("") : '<div class="empty wide">No products have been published yet. The catalogue is ready for the store team to add real stock.</div>'}</div></div></section><section class="marketing-band"><div class="wrap"><div><span class="eyebrow">Easy ordering</span><h2>One shop. Every school day.</h2><p>Search by school, choose colours and sizes, then order the exact uniform you need.</p></div><a class="btn primary" href="/shop">Explore the catalogue</a></div></section></main>${footer()}${chatWidget()}`;
}

function chatWidget() { return `<aside class="product-helper" id="product-helper"><button class="helper-toggle" aria-label="Open shopping helper">${icon("comment-dots")}</button><div class="helper-panel"><div><b>Uniform Kings assistant</b><button data-close-helper>${icon("xmark")}</button></div><p>Hello! Ask me about products, sizes, delivery, exchanges, payments or your order.</p><div class="helper-prompts"><button data-helper-question="How does delivery work?">Delivery</button><button data-helper-question="How do exchanges work?">Exchanges</button><button data-helper-question="How can I pay?">Payments</button></div><form id="helper-search"><input name="q" placeholder="Type your question"><button aria-label="Send question">${icon("paper-plane")}</button></form><div class="helper-results" aria-live="polite"></div></div></aside>`; }


async function adminWalkins() {
  const products = await request("/admin/products");
  const available = products.filter((p) => +p.stock > 0);
  window.__walkinProducts=available;
  window.__posCart = [];
  return `<div class="admin-shell">${adminSide("walkins")}<main>${adminTop("Walk-in sale")}<div class="admin-content"><div class="admin-heading"><div><h1>Walk-in sale</h1><p>Create an in-store sale and print a professional receipt immediately.</p></div><a class="btn ghost" href="/admin/orders">View orders</a></div><div class="pos-layout"><section class="data-card pos-products"><div class="data-head"><div><h3>Sell from live stock</h3><small>Select an item, then select its size and colour.</small></div></div><div class="pos-product-list">${available.length ? available.map((p) => `<button type="button" class="pos-product" data-pos-product="${p.id}" data-pos-slug="${esc(p.slug)}"><b>${esc(p.name)}</b><span>${money(p.price)} · ${p.stock} in stock</span></button>`).join("") : '<div class="empty">No active stock available.</div>'}</div></section><section class="data-card pos-cart"><div class="data-head"><div><h3>Current sale</h3><small>Items are deducted only when you complete the sale.</small></div></div><form id="walkin-form"><div id="walkin-items" class="walkin-items"><div class="empty">Choose a product from the left.</div></div><div class="form-grid"><label>Customer name <small>Optional</small><input name="customer_name" placeholder="Walk-in customer"></label><label>Phone <small>Optional</small><input name="phone" placeholder="0712 345 678"></label><label>Payment method<select name="payment_method"><option>Cash</option><option>M-Pesa</option><option>Card</option><option>Bank transfer</option></select></label></div><div class="pos-total"><span>Total</span><b id="walkin-total">${money(0)}</b></div><button class="btn primary" id="complete-walkin" disabled>Complete sale & print receipt</button></form></section></div></div></main></div>`;
}

async function receiptPage(id) {
  const order = await request(`/admin/orders/${id}`);
  window.__receiptOrder = order;
  const lines = order.items.map((i) => `<tr><td><b>${esc(i.product_name)}</b><small>${esc([i.size,i.colour].filter(Boolean).join(" / "))}</small></td><td>${i.quantity}</td><td>${money(i.unit_price)}</td><td>${money(i.line_total)}</td></tr>`).join("");
  return `<main class="print-page"><div class="print-actions"><a class="btn ghost" href="/admin/orders">${icon("arrow-left")} Back to orders</a><button class="btn primary" data-print="invoice">${icon("print")} Print A4 invoice</button><button class="btn primary" data-print="thermal">${icon("receipt")} Print thermal receipt</button><button class="btn ghost" data-download="invoice" data-order-id="${order.id}">${icon("download")} Download invoice</button><button class="btn ghost" data-download="thermal" data-order-id="${order.id}">${icon("download")} Download receipt</button></div><article class="invoice" id="print-document"><header><div class="brand"><img src="/logo.jpeg" alt=""><span><b>UNIFORM KINGS</b><em>QUALITY UNIFORMS · PROUD FUTURES</em></span></div><div><h1>INVOICE</h1><b>${esc(order.order_number)}</b><small>${new Date(order.created_at).toLocaleString("en-KE")}</small></div></header><section class="invoice-meta"><div><b>Billed to</b><span>${esc(order.customer_name)}</span><span>${esc(order.phone || "Walk-in customer")}</span><span>${esc(order.email || "")}</span></div><div><b>Payment</b><span>${esc(order.checkout_method.replaceAll("_", " "))}</span><b>Order status</b><span>${esc(order.status.replaceAll("_", " "))}</span></div></section><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${lines}</tbody></table><section class="invoice-total"><span>Subtotal</span><b>${money(order.subtotal)}</b><span>Delivery</span><b>${money(order.delivery_fee)}</b><strong>Total paid</strong><strong>${money(order.total)}</strong></section><footer>Thank you for choosing Uniform Kings.<br>Keep this receipt as proof of purchase.</footer></article></main>`;
}

async function orderDetailPage(id) {
  const order = await request(`/admin/orders/${id}`);
  const preview = await receiptPage(id);
  const editable = order.status !== "completed";
  const controls = editable ? `<form id="order-edit-form" data-order-id="${order.id}" class="order-edit-card"><div class="order-edit-title"><b>Edit open order</b><small>Customer and fulfilment details can be changed until completion.</small></div><label>Customer<input name="customer_name" value="${esc(order.customer_name)}" required></label><label>Phone<input name="phone" value="${esc(order.phone || "")}"></label><label>Email<input name="email" type="email" value="${esc(order.email || "")}"></label><label>Status<select name="status">${["pending_payment","paid","processing","awaiting_personalisation","ready_dispatch","dispatched","ready_pickup","delivered","completed","cancelled","refunded"].map((status) => `<option value="${status}" ${order.status === status ? "selected" : ""}>${status.replaceAll("_", " ")}</option>`).join("")}</select></label><label>Payment<select name="payment_status">${["pending","paid","failed","refunded"].map((status) => `<option value="${status}" ${order.payment_status === status ? "selected" : ""}>${status}</option>`).join("")}</select></label><label class="wide-field">Delivery details<input name="delivery_address" value="${esc(order.delivery_address || "")}"></label><button class="btn primary">Save order</button></form>` : `<div class="order-locked">${icon("lock")} This order is complete and locked from editing. Printing and downloads remain available.</div>`;
  return preview.replace("<h1>INVOICE</h1>", '<h1><span class="invoice-label">TAX INVOICE</span><span class="receipt-label">SALES RECEIPT</span></h1>').replace('<b>Payment</b><span>walkin</span>', "").replace('<article class="invoice"', `${controls}<article class="invoice"`);
}

function renderPosCart() {
  const target = document.querySelector("#walkin-items"), items = window.__posCart || [];
  if (!target) return;
  target.innerHTML = items.length ? items.map((item, index) => `<div class="walkin-line"><div><b>${esc(item.name)}</b><small>${esc([item.size,item.colour].filter(Boolean).join(" / ") || "Standard")}</small></div><div class="pos-qty"><button type="button" data-pos-qty="${index}" data-delta="-1">−</button><b>${item.quantity}</b><button type="button" data-pos-qty="${index}" data-delta="1">+</button></div><b>${money(item.price * item.quantity)}</b><button type="button" class="remove" data-pos-remove="${index}">${icon("trash")}</button></div>`).join("") : '<div class="empty">Choose a product from the left.</div>';
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  document.querySelector("#walkin-total").textContent = money(total);
  document.querySelector("#complete-walkin").disabled = !items.length;
}

document.addEventListener("click", async (event) => {
  const download = event.target.closest("[data-download]");
  if (download) {
    const response = await fetch(`${API}/admin/orders/${download.dataset.orderId}/pdf?format=${download.dataset.download === "thermal" ? "thermal" : "invoice"}`, { credentials: "include" });
    if (!response.ok) return toast("Could not prepare the PDF.", "error");
    const blob = await response.blob(), url = URL.createObjectURL(blob), anchor = document.createElement("a");
    const buyer = String(window.__receiptOrder?.customer_name || "walk-in-customer").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "walk-in-customer";
    const orderNumber = String(window.__receiptOrder?.order_number || download.dataset.orderId);
    anchor.href = url; anchor.download = `${download.dataset.download === "thermal" ? "receipt" : "invoice"}-${buyer}-${orderNumber}.pdf`; anchor.click(); URL.revokeObjectURL(url); return;
  }
  const print = event.target.closest("[data-print]");
  if (print) { document.body.classList.toggle("thermal-print", print.dataset.print === "thermal"); window.print(); document.body.classList.remove("thermal-print"); return; }
  const productButton = event.target.closest("[data-pos-product]");
  if (productButton) {
    try {
      const product = await request(`/products/${productButton.dataset.posSlug}`);
      const option = product.variants.filter((v) => v.stock > 0);
      if (!option.length) return toast("This product has no available options.", "error");
      document.querySelector(".pos-picker")?.remove();
      const picker = document.createElement("div"); picker.className = "pos-picker";
      picker.innerHTML = `<div class="pos-picker-card"><header><div><span>${icon("cart-plus")}</span><div><small>Add to walk-in sale</small><h2>${esc(product.name)}</h2><p>${money(product.price)} · ${product.stock} total in stock</p></div></div><button type="button" data-close-pos aria-label="Close">${icon("xmark")}</button></header><div class="pos-picker-options">${option.map((variant) => `<button type="button" data-pos-option="${variant.id}"><span>${icon("shirt")}</span><b>${esc([variant.size,variant.colour].filter(Boolean).join(" / ") || "Standard")}</b><small>${variant.stock} available</small><strong>${money(+product.price + +variant.price_adjustment)}</strong></button>`).join("")}</div><footer>Choose the exact size and colour. It will be added to the current sale.</footer></div>`;
      picker.__product = product; document.body.appendChild(picker);
    } catch (error) { toast(error.message, "error"); }
  }
  if (event.target.closest("[data-close-pos]") || event.target.classList.contains("pos-picker")) { document.querySelector(".pos-picker")?.remove(); return; }
  const posOption = event.target.closest("[data-pos-option]");
  if (posOption) {
    const picker = posOption.closest(".pos-picker"), product = picker.__product, selection = product.variants.find((variant) => +variant.id === +posOption.dataset.posOption);
    const existing = window.__posCart.find((item) => item.variant_id === selection.id);
    if (existing) existing.quantity = Math.min(existing.quantity + 1, selection.stock); else window.__posCart.push({ variant_id:selection.id, name:product.name, size:selection.size, colour:selection.colour, stock:selection.stock, price:+product.price + +selection.price_adjustment, quantity:1 });
    picker.remove(); renderPosCart(); toast(`${product.name} added to the sale.`); return;
  }
  const quantity = event.target.closest("[data-pos-qty]");
  if (quantity) { const item=window.__posCart[+quantity.dataset.posQty]; item.quantity=Math.max(1,Math.min(item.stock,item.quantity + +quantity.dataset.delta)); renderPosCart(); }
  const remove = event.target.closest("[data-pos-remove]");
  if (remove) { window.__posCart.splice(+remove.dataset.posRemove,1); renderPosCart(); }
});

let draggedCategoryRow=null;
document.addEventListener("dragstart",(event)=>{const row=event.target.closest("[data-category-row]");if(!row)return;draggedCategoryRow=row;row.classList.add("dragging");event.dataTransfer.effectAllowed="move";});
document.addEventListener("dragover",(event)=>{const row=event.target.closest("[data-category-row]");if(!row||!draggedCategoryRow||row===draggedCategoryRow)return;event.preventDefault();const box=row.getBoundingClientRect();row.parentElement.insertBefore(draggedCategoryRow,event.clientY<box.top+box.height/2?row:row.nextSibling);});
document.addEventListener("dragend",async()=>{
  if(!draggedCategoryRow)return;draggedCategoryRow.classList.remove("dragging");draggedCategoryRow=null;
  const ordered=[...document.querySelectorAll("[data-category-row]")];
  try{await Promise.all(ordered.map((row,index)=>{const category=(window.__adminCategories||[]).find((item)=>+item.id===+row.dataset.categoryRow);if(!category)return Promise.resolve();category.sort_order=(index+1)*10;return request(`/admin/categories/${category.id}`,{method:"PATCH",body:JSON.stringify({...category,is_active:!!category.is_active})});}));toast("Category order saved.");}
  catch(error){toast(error.message,"error");render();}
});

document.addEventListener("submit", async (event) => {
  if (event.target.id !== "walkin-form") return;
  event.preventDefault(); const form=event.target, button=form.querySelector("#complete-walkin"); button.disabled=true; button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Completing sale…';
  try { const body=Object.fromEntries(new FormData(form)); body.items=window.__posCart.map((item)=>({variant_id:item.variant_id,quantity:item.quantity})); body.notes=`Walk-in payment: ${body.payment_method}`; const order=await request("/admin/walkins",{method:"POST",body:JSON.stringify(body)}); toast("Sale completed. Receipt ready."); go(`/admin/receipt/${order.id}`); } catch(error) { toast(error.message,"error"); button.disabled=false; button.textContent="Complete sale & print receipt"; }
});

document.addEventListener("submit", async (event) => {
  if (event.target.id !== "order-edit-form") return;
  event.preventDefault(); event.stopImmediatePropagation();
  const form = event.target, button = form.querySelector("button"); button.disabled = true; button.innerHTML = `${icon("spinner")} Saving…`;
  try { await request(`/admin/orders/${form.dataset.orderId}`, { method:"PATCH", body:JSON.stringify(Object.fromEntries(new FormData(form))) }); toast("Order details saved."); render(); }
  catch (error) { toast(error.message, "error"); button.disabled = false; button.textContent = "Save order"; }
}, true);

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.id !== "edit-product-form") return;
  event.preventDefault(); const button = form.querySelector("button"); button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving…';
  try {
    const fd = new FormData(form), body = Object.fromEntries(fd); body.is_featured = form.querySelector('[name="is_featured"]').checked; body.is_new = form.querySelector('[name="is_new"]').checked;
    await request(`/admin/products/${form.dataset.productId}`, { method:"PATCH", body:JSON.stringify(body) });
    await request(`/admin/products/${form.dataset.productId}/variants`, { method:"PUT", body:JSON.stringify({ variants: variantsWithStock(form) }) });
    const selection=approvedImages(fd.getAll("images")); const images = new FormData(); selection.accepted.forEach((file) => images.append("images", file)); images.append("alt_text", fd.get("name"));
    if ([...images.keys()].some((key) => key === "images")) await request(`/admin/products/${form.dataset.productId}/images`, { method:"POST", body:images });
    await Promise.all([...window.__deletedProductImages].map((imageId)=>request(`/admin/products/${form.dataset.productId}/images/${imageId}`,{method:"DELETE"})));
    toast(selection.rejected.length?`Changes saved. ${selection.rejected.join("; ")}. Other images uploaded successfully.`:"All product details saved.",selection.rejected.length?"error":"success"); setTimeout(()=>go("/admin/products"),selection.rejected.length?1400:0);
  } catch (error) { toast(error.message,"error"); button.disabled=false; button.textContent="Save all changes"; }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.matches("form[data-category-edit]")) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const button=form.querySelector("button"), formData=new FormData(form), body=Object.fromEntries(formData);delete body.category_image;
  body.is_active=form.querySelector('[name="is_active"]').checked; button.disabled=true; button.innerHTML=`${icon("spinner")} Saving…`;
  try { await request(`/admin/categories/${form.dataset.categoryEdit}`,{method:"PATCH",body:JSON.stringify(body)});if(form.__removeCategoryImage)await request(`/admin/categories/${form.dataset.categoryEdit}/image`,{method:"DELETE"});const selection=approvedImages(formData.getAll("category_image"));if(selection.accepted[0]){const imageData=new FormData();imageData.append("image",selection.accepted[0]);await request(`/admin/categories/${form.dataset.categoryEdit}/image`,{method:"POST",body:imageData});}toast(selection.rejected.length?`Category saved. ${selection.rejected.join("; ")}.`:"Category saved.",selection.rejected.length?"error":"success");render(); }
  catch(error){ toast(error.message,"error"); button.disabled=false; button.textContent="Save category"; }
}, true);

document.addEventListener("click", (event) => {
  const modal=document.querySelector("[data-category-modal]");
  const removeProductImage=event.target.closest("[data-remove-product-image]");
  if(removeProductImage){const card=removeProductImage.closest("[data-product-image-card]"),imageId=+removeProductImage.dataset.removeProductImage;if(window.__deletedProductImages.has(imageId)){window.__deletedProductImages.delete(imageId);card.classList.remove("pending-removal");removeProductImage.innerHTML=icon("xmark");removeProductImage.setAttribute("aria-label","Remove image");}else{window.__deletedProductImages.add(imageId);card.classList.add("pending-removal");removeProductImage.innerHTML=icon("rotate-left");removeProductImage.setAttribute("aria-label","Undo image removal");}return;}
  const edit=event.target.closest("[data-edit-category]");
  if(edit&&modal){const category=(window.__adminCategories||[]).find((item)=>+item.id===+edit.dataset.editCategory),form=modal.querySelector("form");if(!category)return;form.dataset.categoryEdit=category.id;form.__removeCategoryImage=false;["name","slug","sort_order","description","seo_title","seo_description"].forEach((name)=>{form.elements[name].value=category[name]??"";});form.elements.is_active.checked=!!category.is_active;let imageEditor=form.querySelector(".category-image-editor");if(!imageEditor){imageEditor=document.createElement("div");imageEditor.className="category-image-editor full";form.querySelector(".form-grid").appendChild(imageEditor);}imageEditor.innerHTML=`<b>Category image</b><div class="category-image-row">${category.image_path?`<span class="editable-image"><img src="${asset(category.image_path)}" alt="${esc(category.name)}"><button type="button" data-remove-category-image aria-label="Remove category image">${icon("xmark")}</button></span>`:'<span class="category-no-image">No image uploaded</span>'}<label>Upload replacement <small>Maximum 2 MB</small><input name="category_image" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label></div>`;modal.hidden=false;document.body.classList.add("modal-open");return;}
  const removeCategoryImage=event.target.closest("[data-remove-category-image]");
  if(removeCategoryImage){const form=removeCategoryImage.closest("form");form.__removeCategoryImage=!form.__removeCategoryImage;removeCategoryImage.closest(".editable-image").classList.toggle("pending-removal",form.__removeCategoryImage);removeCategoryImage.innerHTML=icon(form.__removeCategoryImage?"rotate-left":"xmark");return;}
  if(event.target.closest("[data-close-category]")&&modal){modal.hidden=true;document.body.classList.remove("modal-open");}
});

document.addEventListener("submit", async (event) => {
  const form=event.target;
  if(form.id!=="better-product-form")return;
  event.preventDefault(); event.stopImmediatePropagation();
  const fd=new FormData(form), button=form.querySelector("button"); button.disabled=true; button.innerHTML=`${icon("spinner")} Saving…`;
  try {
    const body=Object.fromEntries(fd); body.is_featured=fd.has("is_featured"); body.is_new=fd.has("is_new"); delete body.images; delete body.sizes; delete body.colours;
    const saved=await request("/admin/products",{method:"POST",body:JSON.stringify(body)});
    await request(`/admin/products/${saved.id}/variants`,{method:"POST",body:JSON.stringify({variants:variantsWithStock(form)})});
    const selection=approvedImages(fd.getAll("images")); const images=new FormData(); selection.accepted.forEach((file)=>images.append("images",file)); images.append("alt_text",fd.get("name"));
    if([...images.keys()].some((key)=>key==="images"))await request(`/admin/products/${saved.id}/images`,{method:"POST",body:images});
    toast(selection.rejected.length?`Product saved. ${selection.rejected.join("; ")}. Other images uploaded successfully.`:"Product and options created.",selection.rejected.length?"error":"success"); setTimeout(()=>go("/admin/products"),selection.rejected.length?1400:0);
  } catch(error){toast(error.message,"error");button.disabled=false;button.textContent="Save product and options";}
}, true);

document.addEventListener("submit",(event)=>{const form=event.target;if(!form.matches("[data-admin-product-filter]"))return;event.preventDefault();const params=new URLSearchParams(new FormData(form));for(const [key,value] of [...params])if(!value)params.delete(key);go(`/admin/products${params.size?`?${params}`:""}`);},true);

document.addEventListener("input",(event)=>{if(!event.target.matches("[data-pos-search]"))return;const query=event.target.value.trim().toLowerCase();let visible=0;document.querySelectorAll("[data-pos-product]").forEach((button)=>{const show=!query||button.dataset.searchText.includes(query);button.hidden=!show;if(show)visible++;});const count=document.querySelector("[data-pos-count]");if(count)count.textContent=`${visible} matching product${visible===1?"":"s"}`;});

document.addEventListener("click",(event)=>{if(!event.target.closest("[data-page-retry]"))return;pageLoadRetries=0;app.innerHTML=`<main class="boot"><img src="/logo.jpeg" alt="Uniform Kings"><i class="fa-solid fa-spinner fa-spin"></i><b>Preparing Uniform Kings…</b></main>`;render();});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.id !== "real-checkout-form") return;
  event.preventDefault(); event.stopImmediatePropagation();
  const button = form.querySelector("#checkout-start"); button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Starting checkout…';
  try {
    const cartSnapshot = getCart(); const body = Object.fromEntries(new FormData(form)); body.items = cartSnapshot.map((item) => ({ variant_id:item.variant_id, quantity:item.quantity, personalisation:item.personalisation || "" }));
    const result = await request("/orders", { method:"POST", body:JSON.stringify(body) }); saveCart([]); setStoredCoupon(null);
    let cfg = result.checkout_method.config_json; try { cfg=typeof cfg === "string" ? JSON.parse(cfg) : cfg || {}; } catch {}
    if (result.checkout_method.code === "whatsapp" && cfg.whatsapp_number) {
      const lines = cartSnapshot.map((item) => `• ${item.name} (${[item.size,item.colour].filter(Boolean).join(" / ")}) × ${item.quantity}`).join("\n");
      const message = `Hello Uniform Kings,%0A%0AOrder: ${result.order_number}%0ACustomer: ${body.name}%0APhone: ${body.phone}%0AEmail: ${body.email}%0ADelivery: ${body.delivery_method}%0ALocation: ${body.address}%0A%0AItems:%0A${encodeURIComponent(lines)}%0A%0APlease confirm my order and payment steps.`;
      location.href=`https://wa.me/${cfg.whatsapp_number.replace(/\D/g,"")}?text=${message}`;
    } else if (result.checkout_method.code === "mpesa") {
      const payment = await request("/payments/mpesa/initiate", { method:"POST", body:JSON.stringify({ order_number:result.order_number }) });
      app.innerHTML=`${header()}<main class="success-page">${icon("mobile-screen-button")}<h1>Check your phone</h1><p>${esc(payment.message)}</p><p>Order number: <b>${esc(result.order_number)}</b></p><a class="btn primary" href="/account">View my orders</a></main>${footer()}`;
    } else {
      app.innerHTML=`${header()}<main class="success-page">${icon("circle-check")}<h1>Order received</h1><p>Your order number is <b>${esc(result.order_number)}</b>.</p><p>${esc(result.checkout_method.instructions || "Follow the selected payment instructions.")}</p><a class="btn primary" href="/shop">Continue shopping</a></main>${footer()}`;
    }
  } catch (error) { toast(error.message,"error"); button.disabled=false; button.textContent="Continue with selected option"; }
}, true);

/* ===================================================================
   Storefront completion: schools, wishlist, reviews, packages,
   coupons, tracking, bulk orders and the full customer account.
   Functions declared here replace the earlier versions of the same
   name, which is how this file has always layered its pages.
   =================================================================== */

const SAVED_KEY = "uniform-kings-saved";
const COUPON_KEY = "uniform-kings-coupon";
function savedItems() { try { return JSON.parse(localStorage.getItem(SAVED_KEY)) || []; } catch { return []; } }
function setSavedItems(items) { localStorage.setItem(SAVED_KEY, JSON.stringify(items)); }
function storedCoupon() { try { return JSON.parse(localStorage.getItem(COUPON_KEY)) || null; } catch { return null; } }
function setStoredCoupon(value) { value ? localStorage.setItem(COUPON_KEY, JSON.stringify(value)) : localStorage.removeItem(COUPON_KEY); }
function wishlistIds() { if (!window.__wishlistIds) window.__wishlistIds = new Set(); return window.__wishlistIds; }
async function loadWishlist() {
  if (!me) { window.__wishlistIds = new Set(); return wishlistIds(); }
  try { window.__wishlistIds = new Set((await request("/wishlist")).map((item) => +item.id)); } catch {}
  return wishlistIds();
}
function stars(rating, count) {
  const value = Math.round(+rating || 0);
  if (!+count) return "";
  return `<span class="stars" title="${(+rating).toFixed(1)} out of 5">${[1,2,3,4,5].map((step) => `<i class="fa-${step <= value ? "solid" : "regular"} fa-star"></i>`).join("")}<small>(${count})</small></span>`;
}
function wishlistToggle(product) {
  const saved = wishlistIds().has(+product.id);
  return `<button type="button" class="wish-toggle${saved ? " on" : ""}" data-wish="${+product.id}" aria-label="${saved ? "Remove from" : "Add to"} wishlist" title="${saved ? "Saved to wishlist" : "Save to wishlist"}"><i class="fa-${saved ? "solid" : "regular"} fa-heart"></i></button>`;
}

function productCard(product) {
  const images = String(product.image_paths || product.image_path || "").split("|").filter(Boolean);
  const discount = +product.compare_price > +product.price ? Math.round((1 - +product.price / +product.compare_price) * 100) : 0;
  const saving = discount ? +product.compare_price - +product.price : 0;
  const sizes = String(product.size_list || "").split(",").filter(Boolean).slice(0, 5);
  const inStock = +product.stock > 0;
  return `<article class="product-card storefront-card"><a class="product-img" href="/product/${esc(product.slug)}"><div class="card-image-track">${images.length ? images.map((src) => `<img loading="lazy" src="${asset(src)}" alt="${esc(product.name)}">`).join("") : `<span>${icon("shirt")}</span>`}</div>${discount ? `<b class="pill offer-pill">-${discount}% · Save ${money(saving)}</b>` : product.is_new ? '<b class="pill">NEW</b>' : ""}</a>${wishlistToggle(product)}<div class="product-body">${product.school_name ? `<small class="card-school">${icon("school")} ${esc(product.school_name)}</small>` : product.category_name ? `<small class="card-school">${esc(product.category_name)}</small>` : ""}<a class="product-name" href="/product/${esc(product.slug)}">${esc(product.name)}</a>${stars(product.rating_average, product.rating_count)}${sizes.length ? `<div class="card-sizes">${sizes.map((size) => `<span>${esc(size)}</span>`).join("")}</div>` : ""}<div class="card-stock ${inStock ? "in" : "out"}">${inStock ? "In stock" : "Out of stock"}</div><div class="price"><span class="price-values">${discount ? `<del>${money(product.compare_price)}</del>` : ""}<b>${money(product.price)}</b></span></div><a class="btn add card-add" href="/product/${esc(product.slug)}">${icon("cart-plus")} Add to cart</a></div></article>`;
}

/* ---------- Header, footer and navigation ---------- */
function header() {
  const accountLink = me ? (me.role === "customer" ? "/account" : "/admin") : "/login";
  const categoryLinks = (config.categories || []).map((category) => `<a href="/shop?category=${esc(category.slug)}">${esc(category.name)}</a>`).join("");
  return `<header class="top"><div class="mini"><div>Quality uniforms. Confident futures.</div><div><a href="tel:${esc(config.contact_phone || "")}">Help & support</a><a href="/track">Track order</a></div></div><div class="head wrap"><button class="menu" aria-label="Open menu">${icon("bars")}</button><a class="brand" href="/"><img src="/logo.jpeg" alt="Uniform Kings"><span><b>UNIFORM KINGS</b><em>QUALITY UNIFORMS · PROUD FUTURES</em></span></a><form class="search" action="/shop"><input name="q" placeholder="Search uniforms, schools or product codes" aria-label="Search"><button>${icon("magnifying-glass")}<span>Search</span></button></form><nav class="actions"><a href="${accountLink}">${icon("user")}<small>${me ? esc(me.name.split(" ")[0]) : "Sign in"}</small></a><a href="/wishlist">${icon("heart")}<small>Wishlist</small></a><a href="/cart">${icon("bag-shopping")}<small>Cart</small><b class="cart-count">${countCart()}</b></a></nav></div><nav class="nav"><div class="wrap"><a href="/">Home</a><a href="/shop">Shop all</a>${categoryLinks}<a href="/schools">Schools</a><a href="/packages">Uniform sets</a><a href="/shop?new=1">New arrivals</a><a href="/shop?offer=1">Offers</a><a href="/bulk-orders">Bulk orders</a><a href="/contact">Contact</a></div></nav></header><aside class="drawer"><button class="drawer-close">${icon("xmark")}</button><a href="/">Home</a><a href="/shop">Shop all uniforms</a>${categoryLinks}<a href="/schools">Find your school</a><a href="/packages">Complete uniform sets</a><a href="/shop?offer=1">Offers</a><a href="/wishlist">My wishlist</a>${me ? `<a href="${accountLink}">My account</a><a href="/account?section=orders">My orders</a>` : `<a href="/login">Sign in</a><a href="/register">Create account</a>`}<a href="/track">Track an order</a><a href="/bulk-orders">Bulk & corporate orders</a><a href="/contact">Contact us</a><a href="/about">About us</a><a href="/cart">My cart (${countCart()})</a>${me ? '<form id="drawer-logout"><button>Sign out</button></form>' : ""}</aside><div class="scrim"></div>`;
}

function footer() {
  const number = String(config.whatsapp_number || config.contact_phone || "").replace(/\D/g, "");
  const whatsapp = number ? `https://wa.me/${number}?text=${encodeURIComponent("Hello Uniform Kings, I need assistance.")}` : "/contact";
  return `<footer><div class="wrap foot"><div class="foot-brand"><a class="brand" href="/"><img src="/logo.jpeg" alt="Uniform Kings logo"><span><b>UNIFORM KINGS</b><em>QUALITY UNIFORMS · PROUD FUTURES</em></span></a><p>Quality schoolwear, shoes, sportswear and professional uniforms, delivered across Kenya.</p><form id="newsletter-form" class="newsletter"><label>Get new stock and term offers<input name="email" type="email" required placeholder="Your email address"></label><button class="btn primary">Subscribe</button></form><div class="socials"><a href="https://facebook.com" target="_blank" rel="noopener" aria-label="Facebook"><i class="fa-brands fa-facebook-f"></i></a><a href="https://instagram.com" target="_blank" rel="noopener" aria-label="Instagram"><i class="fa-brands fa-instagram"></i></a><a href="https://x.com" target="_blank" rel="noopener" aria-label="X"><i class="fa-brands fa-x-twitter"></i></a>${number ? `<a href="${whatsapp}" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>` : ""}</div></div><div><h4>Uniform Kings</h4><a href="/about">About us</a><a href="/about#story">Our story</a><a href="/schools">School partnerships</a><a href="/bulk-orders">Corporate orders</a><a href="/contact">Careers</a></div><div><h4>Customer service</h4><a href="/contact">Contact us</a><a href="/delivery">Delivery information</a><a href="/returns">Returns & exchanges</a><a href="/size-guide">Size guide</a><a href="/faq">Frequently asked questions</a><a href="/track">Track order</a></div><div><h4>Shop</h4><a href="/shop?category=school-uniforms">School uniforms</a><a href="/shop?category=corporate-uniforms">Corporate uniforms</a><a href="/shop?category=sportswear">Sportswear</a><a href="/shop?category=shoes">Shoes</a><a href="/shop?category=accessories">Accessories</a><a href="/shop?offer=1">Offers</a></div><div><h4>Contact</h4>${config.contact_phone ? `<a href="tel:${esc(config.contact_phone)}">${icon("phone")} ${esc(config.contact_phone)}</a>` : ""}${number ? `<a href="${whatsapp}" target="_blank" rel="noopener">${icon("comment-dots")} WhatsApp us</a>` : ""}${config.contact_email ? `<a href="mailto:${esc(config.contact_email)}">${icon("envelope")} ${esc(config.contact_email)}</a>` : ""}<span>${icon("location-dot")} Nairobi, Kenya</span><span>${icon("clock")} Mon–Sat, 8:30am – 6:00pm</span></div></div><div class="pay-row wrap"><span>We accept</span><b>M-Pesa</b><b>Visa</b><b>Mastercard</b><b>Bank transfer</b><b>Cash on delivery</b></div><div class="copyright wrap"><span>© ${new Date().getFullYear()} Uniform Kings. All rights reserved.</span><span><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms and conditions</a> · <a href="/refunds">Refund policy</a></span></div></footer><nav class="bottom"><a href="/">${icon("house")}<span>Home</span></a><a href="/shop">${icon("border-all")}<span>Shop</span></a><a href="/schools">${icon("school")}<span>Schools</span></a><a href="/wishlist">${icon("heart")}<span>Wishlist</span></a><a href="/cart">${icon("bag-shopping")}<span>Cart</span><b class="cart-count">${countCart()}</b></a></nav>${whatsappFloat()}`;
}

function whatsappFloat() {
  const number = String(config.whatsapp_number || config.contact_phone || "").replace(/\D/g, "");
  if (!number) return "";
  let message = "Hello Uniform Kings, I need assistance.";
  const product = window.__product;
  if (location.pathname.startsWith("/product/") && product) message = `Hello Uniform Kings, I am interested in ${product.name} (${product.sku}).`;
  if (location.pathname === "/track" && new URLSearchParams(location.search).get("order")) message = `Hello Uniform Kings, I need help with order ${new URLSearchParams(location.search).get("order")}.`;
  return `<a class="wa-float" href="https://wa.me/${number}?text=${encodeURIComponent(message)}" target="_blank" rel="noopener" aria-label="Chat on WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>`;
}

/* ---------- Information pages ---------- */
function informationPage(page) {
  const number = String(config.whatsapp_number || config.contact_phone || "").replace(/\D/g, "");
  const contact = number ? `https://wa.me/${number}?text=${encodeURIComponent("Hello Uniform Kings, I need assistance.")}` : `mailto:${config.contact_email || "admin@uniformkings.co.ke"}`;
  const pages = {
    about: ["About Uniform Kings", "Quality uniforms for schools, teams and workplaces in Kenya.", `<section id="story"><h2>Our story</h2><p>Uniform Kings was built to take the guesswork out of buying uniforms. Parents, schools and workplaces should be able to find the right item, in the right colour and the right size, without walking from shop to shop.</p></section><section id="why-us"><h2>Why choose us</h2><ul class="tick-list"><li>Quality materials made for daily wear</li><li>Correct school colours and approved items</li><li>Easy size selection and size guidance</li><li>Secure checkout with M-Pesa and other options</li><li>Countrywide delivery and shop collection</li><li>School-approved uniform sets</li><li>Straightforward exchanges</li><li>Bulk and corporate orders</li></ul></section><section id="quality"><h2>Quality you can rely on</h2><p>Every item in the catalogue is described with its real colours, sizes and fabric so that what arrives is what you expected.</p></section><section id="contact"><h2>Customer care</h2><p>Need product, size, delivery or order assistance? Talk directly to the Uniform Kings team.</p><a class="btn primary" href="${contact}" target="_blank" rel="noopener">Chat with us ${icon("comment-dots")}</a></section>`],
    delivery: ["Delivery information", "Uniform delivery, school delivery and shop collection across Kenya.", `<h2>Delivery and collection</h2><p>Home delivery, school delivery, courier pickup points and shop collection are offered at checkout. The delivery fee is calculated from the zone you select, and larger orders can qualify for free delivery.</p><h2>Delivery times</h2><p>Nairobi orders are usually delivered within one to two working days. Orders to other counties travel by courier and typically arrive within two to four working days.</p><h2>Before placing an order</h2><p>Confirm the phone number, delivery location, sizes and colours. Our team may call you if anything needs to be clarified.</p><a class="btn primary" href="/track">Track an order ${icon("truck-fast")}</a>`],
    returns: ["Returns and exchanges", "How to exchange a uniform size or return an item to Uniform Kings.", `<h2>Exchanges</h2><p>If a size is not right, request an exchange from your account within 7 days of delivery. The item must be unworn, unwashed and in its original packaging with tags attached.</p><h2>Returns</h2><p>Unworn items in a resalable condition can be returned within 7 days. Refunds are made using the original payment method once the item has been received and checked.</p><h2>Personalised items</h2><p>Items with embroidery, printed names, admission numbers or a school badge cannot be returned or exchanged unless they are faulty or were supplied incorrectly.</p><h2>How to request</h2><p>Sign in, open <b>My account → Returns and exchanges</b>, choose the order and tell us what needs to change. You can attach a photo. Our team replies with the next step.</p><a class="btn primary" href="/account?section=returns">Start a request ${icon("rotate-left")}</a>`],
    privacy: ["Privacy policy", "How Uniform Kings handles account, order, delivery and payment information.", `<h2>Information we use</h2><p>We use the information customers provide to operate accounts, prepare orders, arrange delivery, process enabled checkout methods and provide customer support.</p><h2>Security and sharing</h2><p>We limit access to operational information and do not sell customer information. Payment services may process the information required to complete a selected transaction. Passwords are stored only as irreversible hashes and the site is served over HTTPS.</p><h2>Your choices</h2><p>Contact us to ask about your account information, request corrections, or unsubscribe from our newsletter at any time.</p><a class="btn primary" href="/contact">Contact customer care</a>`],
    terms: ["Terms and conditions", "The terms that apply when you shop with Uniform Kings.", `<h2>Using this website</h2><p>By placing an order you confirm that the details you provide are accurate and that you are authorised to use the payment method selected.</p><h2>Prices and availability</h2><p>Prices are shown in Kenyan Shillings and include any stated discounts. Stock is held for an order once payment is confirmed. If an item becomes unavailable we will contact you to arrange a replacement or a refund.</p><h2>Orders and payment</h2><p>An order is accepted when payment is confirmed or, for pay-on-collection and cash-on-delivery orders, when our team confirms it with you. We may decline an order where the details cannot be verified.</p><h2>Delivery</h2><p>Delivery times are estimates. We are not responsible for delays caused by incorrect delivery details.</p><h2>Personalisation</h2><p>Names, admission numbers, badges and logos are produced exactly as supplied at checkout, so please check the spelling before ordering.</p><a class="btn primary" href="/contact">Ask a question</a>`],
    refunds: ["Refund policy", "When and how Uniform Kings issues refunds.", `<h2>When a refund applies</h2><p>Refunds are issued for approved returns, for orders cancelled before dispatch, and for items that cannot be supplied.</p><h2>How refunds are made</h2><p>Refunds go back to the original payment method. M-Pesa refunds are normally completed within three working days of approval; bank and card refunds can take up to ten working days depending on the provider.</p><h2>Deductions</h2><p>Delivery charges are refunded only where the return is caused by a fault or an incorrect item being supplied.</p><h2>Non-refundable items</h2><p>Personalised uniform items are non-refundable unless faulty or supplied incorrectly.</p><a class="btn primary" href="/account?section=returns">Request a refund</a>`],
  };
  const [title, description, body] = pages[page] || pages.about;
  setSeo({ title: `${title} | Uniform Kings Kenya`, description, path: `/${page}` });
  return `${header()}<main class="wrap info-page"><div class="crumb">Home / ${esc(title)}</div><h1>${esc(title)}</h1><p class="info-lead">${esc(description)}</p>${body}</main>${footer()}`;
}

function sizeGuidePage() {
  setSeo({ title: "School Uniform Size Guide | Uniform Kings Kenya", description: "Age, clothing and shoe size guidance to help you choose the right school or corporate uniform size.", path: "/size-guide" });
  const ageRows = [["Age 3–4","98–104 cm","53 cm","Reception"],["Age 5–6","110–116 cm","57 cm","Grade 1"],["Age 7–8","122–128 cm","61 cm","Grade 2–3"],["Age 9–10","134–140 cm","65 cm","Grade 4–5"],["Age 11–12","146–152 cm","69 cm","Grade 6–7"],["Age 13–14","158–164 cm","73 cm","Grade 8–9"]];
  const adultRows = [["Small","36–38 in","71–76 cm"],["Medium","39–41 in","79–84 cm"],["Large","42–44 in","86–91 cm"],["Extra Large","45–47 in","94–99 cm"],["2XL","48–50 in","102–107 cm"]];
  const shoeRows = [["UK 10","28","17.8 cm"],["UK 11","29","18.5 cm"],["UK 12","30","19.4 cm"],["UK 13","32","20.3 cm"],["UK 1","33","21.0 cm"],["UK 2","34","21.6 cm"],["UK 3","35","22.5 cm"],["UK 4","36","23.1 cm"],["UK 5","38","24.0 cm"],["UK 6","39","24.8 cm"]];
  return `${header()}<main class="wrap info-page size-guide"><div class="crumb">Home / Size guide</div><h1>Uniform size guide</h1><p class="info-lead">Measure once and order with confidence. If a child is between two sizes, choose the larger one so the uniform lasts the school year.</p>
  <section><h2>How to measure</h2><ul class="tick-list"><li><b>Height</b> — stand against a wall without shoes and measure to the top of the head.</li><li><b>Chest</b> — measure around the fullest part, keeping the tape level.</li><li><b>Waist</b> — measure where the trousers or skirt will sit, not at the hips.</li><li><b>Foot</b> — stand on paper, mark the heel and longest toe, then measure between the marks.</li></ul></section>
  <section><h2>Children's sizes</h2><div class="table-wrap"><table><thead><tr><th>Size</th><th>Height</th><th>Chest</th><th>Typical class</th></tr></thead><tbody>${ageRows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>
  <section><h2>Adult and staff sizes</h2><div class="table-wrap"><table><thead><tr><th>Size</th><th>Chest</th><th>Waist</th></tr></thead><tbody>${adultRows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>
  <section><h2>Shoe sizes</h2><div class="table-wrap"><table><thead><tr><th>UK</th><th>EU</th><th>Foot length</th></tr></thead><tbody>${shoeRows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>
  <section><h2>Still not sure?</h2><p>Send us the child's age, height and current size and our team will recommend the right fit.</p><a class="btn primary" href="/contact">Ask for a size recommendation</a></section></main>${footer()}`;
}

function faqPage() {
  setSeo({ title: "Frequently Asked Questions | Uniform Kings Kenya", description: "Answers about ordering school uniforms online, sizes, delivery, payment, exchanges and bulk orders in Kenya.", path: "/faq" });
  const faqs = [
    ["How do I find my child's school uniform?", "Open the Schools page, search for the school by name or filter by county and school type, then open the school page to see only the items approved for that school."],
    ["What sizes do you stock?", "Children's sizes run from Age 3–4 to Age 13–14, and adult uniforms run from Small to 2XL, with waist and shoe sizes where they apply. The size guide explains how to measure."],
    ["How do I pay?", "You can pay with M-Pesa, a card, a bank transfer, cash on delivery in approved areas, or on collection at the shop. Schools and companies can also be invoiced."],
    ["How long does delivery take?", "Nairobi deliveries usually arrive within one to two working days. Other counties are delivered by courier within two to four working days."],
    ["Can I collect my order instead?", "Yes. Choose shop collection or a pickup point at checkout and we will tell you when the order is ready."],
    ["Can I exchange a size?", "Yes. Unworn items with tags can be exchanged within 7 days. Request the exchange from My account → Returns and exchanges."],
    ["Do you add names or badges?", "Selected items can carry a student name, admission number, school badge or company logo. Any personalisation cost is shown before you add the item to the cart."],
    ["Do you supply schools and companies?", "Yes. Use the bulk orders page to request a quotation and our team will reply with pricing, branding options and delivery dates."],
  ];
  return `${header()}<main class="wrap info-page"><div class="crumb">Home / FAQ</div><h1>Frequently asked questions</h1><p class="info-lead">Quick answers about ordering uniforms from Uniform Kings.</p><div class="faq-list">${faqs.map(([question, answer]) => `<details><summary>${esc(question)}</summary><p>${esc(answer)}</p></details>`).join("")}</div><section><h2>Still need help?</h2><a class="btn primary" href="/contact">Contact our team</a></section></main>${footer()}`;
}

function contactPage() {
  setSeo({ title: "Contact Uniform Kings | Uniform Shop in Kenya", description: "Call, WhatsApp, email or message Uniform Kings for uniform, size, delivery and order support in Kenya.", path: "/contact" });
  const number = String(config.whatsapp_number || config.contact_phone || "").replace(/\D/g, "");
  return `${header()}<main class="wrap info-page contact-page"><div class="crumb">Home / Contact us</div><h1>Contact Uniform Kings</h1><p class="info-lead">Our team answers uniform, size, delivery and order questions during shop hours.</p><div class="contact-grid"><form id="contact-form"><div class="form-grid"><label>Your name<input name="name" required value="${esc(me?.name || "")}"></label><label>Email address<input type="email" name="email" required value="${esc(me?.email || "")}"></label><label>Phone number<input name="phone" placeholder="e.g. 0712 345 678"></label><label>Subject<input name="subject" placeholder="Order, sizes, delivery…"></label><label class="full">Message<textarea name="message" rows="6" required></textarea></label></div><button class="btn primary">Send message</button></form><aside class="contact-aside"><h2>Other ways to reach us</h2>${config.contact_phone ? `<a href="tel:${esc(config.contact_phone)}">${icon("phone")} ${esc(config.contact_phone)}</a>` : ""}${number ? `<a href="https://wa.me/${number}" target="_blank" rel="noopener">${icon("comment-dots")} WhatsApp</a>` : ""}${config.contact_email ? `<a href="mailto:${esc(config.contact_email)}">${icon("envelope")} ${esc(config.contact_email)}</a>` : ""}<p>${icon("location-dot")} Nairobi, Kenya</p><p>${icon("clock")} Monday to Saturday, 8:30am – 6:00pm</p><h2>Looking for something else?</h2><a href="/track">Track an order</a><a href="/bulk-orders">Request a bulk quotation</a><a href="/faq">Read the FAQ</a></aside></div></main>${footer()}`;
}

/* ---------- Schools ---------- */
function recentSchools(slug, name) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem("uniform-kings-schools")) || []; } catch {}
  if (slug) {
    list = [{ slug, name }, ...list.filter((item) => item.slug !== slug)].slice(0, 6);
    localStorage.setItem("uniform-kings-schools", JSON.stringify(list));
  }
  return list;
}

async function schoolsPage() {
  const sp = new URLSearchParams(location.search);
  const data = await request("/schools?" + new URLSearchParams([...sp].filter(([key]) => ["q", "location", "type"].includes(key))));
  const recent = recentSchools();
  setSeo({ title: "Find Your School | School Uniforms in Kenya | Uniform Kings", description: "Search for your school and see every approved uniform item, from shirts and sweaters to shoes, sportswear and accessories.", path: "/schools" });
  const popular = data.schools.filter((school) => school.is_featured).slice(0, 8);
  return `${header()}<main class="wrap schools-page"><div class="crumb">Home / Schools</div>
  <section class="school-hero"><span class="eyebrow">Find your school</span><h1>Every approved uniform, in one place</h1><p>Search for a school and open its page to see only the items that school approves — in the right colours, sizes and designs.</p>
  <form class="school-search" action="/schools"><label class="grow">${icon("magnifying-glass")}<input name="q" value="${esc(sp.get("q") || "")}" placeholder="Type a school name, e.g. Greenfield Academy"></label><label><select name="location"><option value="">All locations</option>${data.locations.map((item) => `<option ${sp.get("location") === item ? "selected" : ""}>${esc(item)}</option>`).join("")}</select></label><label><select name="type"><option value="">All school types</option>${data.types.map((item) => `<option ${sp.get("type") === item ? "selected" : ""}>${esc(item)}</option>`).join("")}</select></label><button class="btn primary">Search schools</button></form></section>
  ${recent.length ? `<section class="school-strip"><h2>Recently viewed</h2><div class="chips">${recent.map((item) => `<a href="/school/${esc(item.slug)}">${icon("clock-rotate-left")} ${esc(item.name)}</a>`).join("")}</div></section>` : ""}
  ${popular.length && !sp.get("q") ? `<section class="school-strip"><h2>Popular schools</h2><div class="chips">${popular.map((school) => `<a href="/school/${esc(school.slug)}">${icon("star")} ${esc(school.name)}</a>`).join("")}</div></section>` : ""}
  <section class="section"><div class="section-head"><div><span class="eyebrow">${data.schools.length} school${data.schools.length === 1 ? "" : "s"}</span><h2>All schools</h2></div></div>
  <div class="school-cards">${data.schools.length ? data.schools.map((school) => `<article class="school-card"><div class="school-logo">${school.logo_path ? `<img loading="lazy" src="${asset(school.logo_path)}" alt="${esc(school.name)} logo">` : icon("school")}</div><div><b>${esc(school.name)}</b><small>${icon("location-dot")} ${esc(school.location || "Kenya")}${school.school_type ? ` · ${esc(school.school_type)}` : ""}</small><span class="school-count">${school.product_count} uniform item${+school.product_count === 1 ? "" : "s"}</span></div><a class="btn ghost" href="/school/${esc(school.slug)}">View uniform</a></article>`).join("") : '<div class="empty wide">No schools match that search yet. Try another name or ask us to add your school.</div>'}</div></section>
  <section class="school-cta"><h2>Is your school missing?</h2><p>Tell us the school name and we will set up its uniform page.</p><a class="btn primary" href="/contact">Request a school page</a></section></main>${footer()}`;
}

async function schoolPage(slug) {
  const data = await request("/schools/" + encodeURIComponent(slug));
  const { school, products, packages } = data;
  recentSchools(school.slug, school.name);
  setSeo({
    title: `${school.name} Uniform | Buy Online | Uniform Kings Kenya`,
    description: `Shop approved ${school.name} uniform items${school.location ? ` in ${school.location}` : ""}: shirts, sweaters, trousers, skirts, shoes, sportswear and accessories.`,
    path: `/school/${school.slug}`,
    image: school.logo_path ? asset(school.logo_path) : "/logo.jpeg",
    schema: { "@context": "https://schema.org", "@type": "School", name: school.name, address: school.location ? { "@type": "PostalAddress", addressLocality: school.location, addressCountry: "KE" } : undefined, description: school.description || undefined },
  });
  const groups = {};
  for (const item of products) (groups[item.category_name || "Other uniform items"] ||= []).push(item);
  const sections = [
    ["Boys' uniform", products.filter((item) => /boy|male/i.test(item.gender || ""))],
    ["Girls' uniform", products.filter((item) => /girl|female/i.test(item.gender || ""))],
    ["Sports uniform", products.filter((item) => /sport|pe |track|athletic/i.test(`${item.category_name} ${item.name}`))],
    ["Accessories", products.filter((item) => /accessor|bag|sock|tie|belt/i.test(`${item.category_name} ${item.name}`))],
  ].filter(([, list]) => list.length);
  return `${header()}<main class="wrap school-page"><div class="crumb"><a href="/">Home</a> / <a href="/schools">Schools</a> / ${esc(school.name)}</div>
  <header class="school-banner"><div class="school-logo big">${school.logo_path ? `<img src="${asset(school.logo_path)}" alt="${esc(school.name)} logo">` : icon("school")}</div><div><span class="eyebrow">School uniform</span><h1>${esc(school.name)}</h1><p>${icon("location-dot")} ${esc(school.location || "Kenya")}${school.school_type ? ` · ${esc(school.school_type)}` : ""}</p>${school.description ? `<p class="school-about">${esc(school.description)}</p>` : ""}<span class="approved-badge">${icon("circle-check")} School-approved items</span></div></header>
  ${school.announcement ? `<div class="school-announcement">${icon("bullhorn")} ${esc(school.announcement)}</div>` : ""}
  ${school.uniform_requirements ? `<section class="requirements"><h2>Uniform requirements</h2><p>${esc(school.uniform_requirements)}</p></section>` : ""}
  ${packages.length ? `<section class="section"><div class="section-head"><div><span class="eyebrow">Save time</span><h2>Complete uniform sets</h2></div></div><div class="package-cards">${packages.map((pack) => `<a class="package-card" href="/package/${esc(pack.slug)}"><b>${esc(pack.name)}</b><small>${esc(pack.description || "A full uniform set ready to order.")}</small>${+pack.discount_percent ? `<span class="pill">Save ${(+pack.discount_percent).toFixed(0)}%</span>` : ""}<span class="btn ghost">Build this set</span></a>`).join("")}</div></section>` : ""}
  ${sections.map(([title, list]) => `<section class="section"><div class="section-head"><div><h2>${esc(title)}</h2></div></div><div class="products">${list.map(productCard).join("")}</div></section>`).join("")}
  <section class="section"><div class="section-head"><div><span class="eyebrow">${products.length} item${products.length === 1 ? "" : "s"}</span><h2>All ${esc(school.name)} uniform</h2></div></div>
  ${Object.entries(groups).length ? Object.entries(groups).map(([name, list]) => `<h3 class="group-head">${esc(name)}</h3><div class="products">${list.map(productCard).join("")}</div>`).join("") : '<div class="empty wide">Uniform items for this school are being added. Contact us and we will help you order.</div>'}</section>
  ${school.contact_person || school.contact_phone ? `<section class="school-cta"><h2>School contact</h2><p>${esc(school.contact_person || "")}${school.contact_phone ? ` · ${esc(school.contact_phone)}` : ""}</p></section>` : ""}
  </main>${footer()}`;
}

/* ---------- Complete uniform sets ---------- */
async function packagesPage() {
  const packages = await request("/packages");
  setSeo({ title: "Complete School Uniform Sets | Uniform Kings Kenya", description: "Buy a full school uniform package in one order: shirts, shorts or skirts, a sweater, a tie, socks and a tracksuit.", path: "/packages" });
  return `${header()}<main class="wrap info-page"><div class="crumb">Home / Uniform sets</div><h1>Complete uniform sets</h1><p class="info-lead">Order everything for the new term at once. Choose the size for each item before adding the set to your cart.</p><div class="package-cards">${packages.length ? packages.map((pack) => `<a class="package-card" href="/package/${esc(pack.slug)}"><b>${esc(pack.name)}</b>${pack.school_name ? `<em>${icon("school")} ${esc(pack.school_name)}</em>` : ""}<small>${esc(pack.description || "A full uniform set ready to order.")}</small><span>${pack.item_count} item${+pack.item_count === 1 ? "" : "s"}</span>${+pack.discount_percent ? `<span class="pill">Save ${(+pack.discount_percent).toFixed(0)}%</span>` : ""}<span class="btn ghost">Build this set</span></a>`).join("") : '<div class="empty wide">Uniform sets will appear here as soon as the store publishes them.</div>'}</div></main>${footer()}`;
}

async function packagePage(slug) {
  const pack = await request("/packages/" + encodeURIComponent(slug));
  window.__package = pack;
  const total = pack.items.reduce((sum, item) => sum + +item.price * item.quantity, 0);
  const discounted = total * (1 - +pack.discount_percent / 100);
  setSeo({ title: `${pack.name} | Uniform Kings Kenya`, description: pack.description || `Build the ${pack.name} uniform set and choose a size for every item.`, path: `/package/${pack.slug}` });
  return `${header()}<main class="wrap info-page package-page"><div class="crumb"><a href="/">Home</a> / <a href="/packages">Uniform sets</a> / ${esc(pack.name)}</div><h1>${esc(pack.name)}</h1>${pack.school_name ? `<p class="info-lead">${icon("school")} Approved for <a href="/school/${esc(pack.school_slug)}">${esc(pack.school_name)}</a></p>` : ""}${pack.description ? `<p class="info-lead">${esc(pack.description)}</p>` : ""}
  <form id="package-form" class="package-builder">${pack.items.map((item, index) => `<div class="package-row"><div class="package-thumb">${item.image_path ? `<img src="${asset(item.image_path)}" alt="${esc(item.name)}">` : icon("shirt")}</div><div><b>${esc(item.name)}</b><small>${item.quantity} × ${money(item.price)}</small></div><label>Size and colour<select name="variant-${index}" data-product="${item.id}" required><option value="">Choose an option</option>${item.variants.map((variant) => `<option value="${variant.id}" ${variant.stock < 1 ? "disabled" : ""}>${esc([variant.size, variant.colour].filter(Boolean).join(" · ") || "Standard")}${variant.stock < 1 ? " — out of stock" : ""}</option>`).join("")}</select></label><label class="qty-label">Quantity<input type="number" name="qty-${index}" min="1" max="20" value="${item.quantity}"></label></div>`).join("")}
  <div class="package-total"><div><span>Set total</span><b>${money(discounted)}</b>${+pack.discount_percent ? `<del>${money(total)}</del>` : ""}</div><button class="btn primary">${icon("bag-shopping")} Add the whole set to my cart</button></div></form></main>${footer()}`;
}

/* ---------- Wishlist ---------- */
async function wishlistPage() {
  setSeo({ title: "My Wishlist | Uniform Kings", description: "Uniform items you have saved for later.", path: "/wishlist", robots: "noindex,nofollow" });
  if (!me) return `${header()}<main class="wrap info-page"><div class="crumb">Home / Wishlist</div><h1>Your wishlist</h1><p class="info-lead">Sign in to save uniform items and find them on any device.</p><a class="btn primary" href="/login">Sign in</a> <a class="btn ghost" href="/register">Create an account</a></main>${footer()}`;
  const items = await request("/wishlist");
  window.__wishlistIds = new Set(items.map((item) => +item.id));
  return `${header()}<main class="wrap info-page"><div class="crumb">Home / Wishlist</div><h1>Your wishlist</h1><p class="info-lead">${items.length} saved item${items.length === 1 ? "" : "s"}.</p>${items.length ? `<div class="products">${items.map(productCard).join("")}</div>` : `<div class="empty-cart">${icon("heart")}<h2>Nothing saved yet</h2><p>Tap the heart on any product to keep it here.</p><a class="btn primary" href="/shop">Browse uniforms</a></div>`}</main>${footer()}`;
}

/* ---------- Order tracking ---------- */
function trackPage() {
  const number = new URLSearchParams(location.search).get("order") || "";
  setSeo({ title: "Track Your Order | Uniform Kings Kenya", description: "Enter your order number to see the current status of your Uniform Kings order.", path: "/track" });
  return `${header()}<main class="wrap info-page track-page"><div class="crumb">Home / Track order</div><h1>Track your order</h1><p class="info-lead">Enter your order number together with the phone number or email used when ordering.</p><form id="track-form" class="track-form"><label>Order number<input name="order_number" required placeholder="UK-000000-XXXXXX" value="${esc(number)}"></label><label>Phone number or email<input name="contact" required placeholder="0712 345 678"></label><button class="btn primary">${icon("truck-fast")} Track order</button></form><div id="track-result" aria-live="polite"></div>${me ? '<p class="info-lead">Signed in? Your full order history is in <a href="/account?section=orders">My orders</a>.</p>' : ""}</main>${footer()}`;
}

function trackTimeline(order) {
  const steps = [["pending_payment","Order placed"],["paid","Payment confirmed"],["processing","Being prepared"],["ready_dispatch","Ready for dispatch"],["dispatched","On the way"],["delivered","Delivered"],["completed","Completed"]];
  const labels = { pending_payment:"Pending payment", paid:"Paid", processing:"Processing", awaiting_personalisation:"Awaiting personalisation", ready_dispatch:"Ready for dispatch", dispatched:"Dispatched", ready_pickup:"Ready for pickup", delivered:"Delivered", completed:"Completed", cancelled:"Cancelled", refunded:"Refunded" };
  const reached = steps.findIndex(([key]) => key === order.status);
  const cancelled = ["cancelled", "refunded"].includes(order.status);
  const placed = new Date(order.created_at);
  const estimate = new Date(placed.getTime() + 3 * 86400000);
  return `<section class="track-card"><div class="track-head"><div><span class="eyebrow">Order</span><h2>${esc(order.order_number)}</h2></div><span class="status-pill ${cancelled ? "bad" : "good"}">${esc(labels[order.status] || order.status)}</span></div>
  <div class="track-meta"><div><span>Payment</span><b>${esc(order.payment_status)}</b></div><div><span>Delivery</span><b>${esc(order.delivery_method || "To be confirmed")}</b></div><div><span>Destination</span><b>${esc([order.town, order.county].filter(Boolean).join(", ") || order.pickup_location || "—")}</b></div><div><span>Total</span><b>${money(order.total)}</b></div><div><span>Placed</span><b>${placed.toLocaleDateString("en-KE")}</b></div><div><span>Estimated arrival</span><b>${cancelled ? "—" : estimate.toLocaleDateString("en-KE")}</b></div></div>
  ${cancelled ? "" : `<ol class="track-steps">${steps.map(([key, label], index) => `<li class="${index <= reached ? "done" : ""}">${icon(index <= reached ? "circle-check" : "circle")}<span>${esc(label)}</span></li>`).join("")}</ol>`}
  ${order.tracking_note ? `<p class="track-note">${icon("circle-info")} ${esc(order.tracking_note)}</p>` : ""}
  <div class="track-items"><h3>Items</h3>${order.items.map((item) => `<div><span>${esc(item.product_name)}${[item.size, item.colour].filter(Boolean).length ? ` (${esc([item.size, item.colour].filter(Boolean).join(" / "))})` : ""} × ${item.quantity}</span><b>${money(item.line_total)}</b></div>`).join("")}</div>
  <div class="track-actions"><a class="btn ghost" href="/contact">Ask about this order</a>${me ? `<a class="btn ghost" href="/account?section=returns">Request an exchange</a>` : ""}</div></section>`;
}

/* ---------- Bulk and corporate orders ---------- */
function bulkOrdersPage() {
  setSeo({ title: "Bulk & Corporate Uniform Orders in Kenya | Uniform Kings", description: "Request a quotation for school, company, hospital, hotel, security, church or sports team uniforms with branding and countrywide delivery.", path: "/bulk-orders" });
  const sectors = [["school","Schools"],["building","Companies"],["church","Churches"],["shield-halved","Security firms"],["hospital","Hospitals"],["bed","Hotels"],["utensils","Restaurants"],["futbol","Sports teams"],["people-group","Organisations"]];
  return `${header()}<main class="wrap info-page bulk-page"><div class="crumb">Home / Bulk orders</div>
  <section class="bulk-hero"><span class="eyebrow">Bulk & corporate</span><h1>Uniforms for your whole team</h1><p>Tell us what you need and our team will reply with pricing, branding options, fabric choices and a delivery date.</p></section>
  <section class="sector-grid">${sectors.map(([glyph, label]) => `<div>${icon(glyph)}<b>${esc(label)}</b></div>`).join("")}</section>
  <section class="section"><div class="section-head"><div><span class="eyebrow">Free quotation</span><h2>Request a quote</h2></div></div>
  <form id="quote-form" class="quote-form"><div class="form-grid"><label>Organisation name<input name="organisation" required></label><label>Type of organisation<select name="organisation_type"><option value="">Choose one</option>${sectors.map(([, label]) => `<option>${esc(label)}</option>`).join("")}<option>Other</option></select></label><label>Contact person<input name="contact_person" required value="${esc(me?.name || "")}"></label><label>Phone number<input name="phone" required placeholder="e.g. 0712 345 678"></label><label>Email address<input type="email" name="email" required value="${esc(me?.email || "")}"></label><label>Uniform type<input name="uniform_type" placeholder="e.g. branded polo shirts and trousers"></label><label>Required quantity<input type="number" min="1" name="quantity" placeholder="e.g. 120"></label><label>Preferred colours<input name="preferred_colours" placeholder="e.g. navy and gold"></label><label>Required by<input type="date" name="delivery_date"></label><label class="full">Branding requirements<textarea name="branding" rows="3" placeholder="Embroidered logo on the chest, printed name on the back…"></textarea></label><label class="full">Additional instructions<textarea name="instructions" rows="3"></textarea></label><label class="full">Reference image or artwork <small>Maximum 2 MB</small><input type="file" name="attachment" accept="image/*"></label></div><button class="btn primary">${icon("paper-plane")} Send quotation request</button></form></section>
  <section class="school-cta"><h2>Prefer to talk it through?</h2><p>Call or WhatsApp our bulk orders desk and we will help you specify the uniform.</p><a class="btn ghost" href="/contact">Contact the team</a></section></main>${footer()}`;
}

/* ---------- Product details ---------- */
function addCartLine(product, variant, quantity, personalisation = "") {
  const cart = getCart();
  const fee = personalisation ? +product.personalisation_fee || 0 : 0;
  const key = `${variant.id}|${personalisation}`;
  const found = cart.find((item) => `${item.variant_id}|${item.personalisation || ""}` === key);
  if (found) found.quantity = Math.min(found.quantity + quantity, variant.stock);
  else cart.push({
    line_id: key, variant_id: variant.id, product_id: product.id, name: product.name, slug: product.slug,
    image: product.images?.[0]?.image_path || product.image_path, size: variant.size, colour: variant.colour,
    sku: variant.sku, price: +product.price + (+variant.price_adjustment || 0), personalisation, personalisation_fee: fee,
    stock: variant.stock, quantity,
  });
  saveCart(cart);
}
function lineKey(item) { return item.line_id || `${item.variant_id}|${item.personalisation || ""}`; }
function cartSubtotal() { return getCart().reduce((sum, item) => sum + item.quantity * (item.price + (+item.personalisation_fee || 0)), 0); }
function cartPersonalisation() { return getCart().reduce((sum, item) => sum + item.quantity * (+item.personalisation_fee || 0), 0); }

async function product(slug) {
  const p = await request("/products/" + slug); window.__product = p;
  const sizes = [...new Set(p.variants.map((v) => v.size).filter(Boolean))];
  const colours = [...new Set(p.variants.map((v) => v.colour).filter(Boolean))];
  const available = (attribute, value) => p.variants.some((v) => (v[attribute] || "") === value && v.stock > 0);
  const description = p.seo_description || p.short_description || `${p.name} from Uniform Kings. Choose available sizes and colours and order online in Kenya.`;
  const primaryImage = p.images[0]?.image_path ? asset(p.images[0].image_path) : "/logo.jpeg";
  const discount = +p.compare_price > +p.price ? Math.round((1 - +p.price / +p.compare_price) * 100) : 0;
  const inStock = p.variants.some((v) => v.stock > 0);
  const personalisationOptions = String(p.personalisation_options || "Student name,Admission number,School badge,Embroidery").split(",").map((x) => x.trim()).filter(Boolean);
  setSeo({
    title: `${p.seo_title || `${p.name}${p.school_name ? ` – ${p.school_name}` : ""}`} | Uniform Kings Kenya`,
    description, path:`/product/${p.slug}`, image:primaryImage, type:"product",
    schema:{ "@context":"https://schema.org", "@type":"Product", name:p.name, description, image:p.images.map((image) => asset(image.image_path)), sku:p.sku, brand:{"@type":"Brand",name:p.brand || "Uniform Kings"}, category:p.product_type || p.category_name, material:p.material || undefined, color:colours.join(", ") || undefined, size:sizes.join(", ") || undefined, aggregateRating:+p.rating_count ? {"@type":"AggregateRating",ratingValue:Number(p.rating_average),reviewCount:Number(p.rating_count)} : undefined, offers:{"@type":"Offer",url:`${SITE_URL}/product/${p.slug}`,priceCurrency:"KES",price:Number(p.price),availability:inStock?"https://schema.org/InStock":"https://schema.org/OutOfStock",itemCondition:"https://schema.org/NewCondition",seller:{"@type":"Organization",name:"Uniform Kings"}} },
  });
  return `${header()}<main class="wrap product-page"><div class="crumb"><a href="/">Home</a> / <a href="/shop">Shop</a>${p.school_slug ? ` / <a href="/school/${esc(p.school_slug)}">${esc(p.school_name)}</a>` : ""} / ${esc(p.name)}</div>
  <div class="product-grid">
    <div class="gallery"><div class="main-photo" data-zoom>${p.images.length ? `<img id="main-product-image" src="${asset(p.images[0].image_path)}" alt="${esc(p.images[0].alt_text || p.name)}">` : `<span>${icon("shirt")}</span>`}${p.images.length ? `<button type="button" class="zoom-hint" data-open-zoom>${icon("magnifying-glass-plus")} Zoom</button>` : ""}</div><div class="thumbs">${p.images.map((x) => `<button type="button" data-product-image="${asset(x.image_path)}"><img src="${asset(x.image_path)}" alt="${esc(x.alt_text || p.name)}"></button>`).join("")}</div></div>
    <section class="details">
      <span class="eyebrow">${p.school_slug ? `<a href="/school/${esc(p.school_slug)}">${esc(p.school_name)}</a>` : esc(p.category_name || "Uniform Kings")}</span>
      <h1>${esc(p.name)}</h1>
      <div class="detail-rating">${stars(p.rating_average, p.rating_count) || '<small class="no-rating">No reviews yet</small>'}<span class="sku">Product code: ${esc(p.sku)}</span></div>
      <div class="detail-price">${money(p.price)} ${p.compare_price ? `<del>${money(p.compare_price)}</del><b class="pill offer-pill">-${discount}%</b>` : ""}</div>
      <div class="card-stock ${inStock ? "in" : "out"}">${inStock ? `${icon("circle-check")} In stock and ready to ship` : `${icon("circle-exclamation")} Currently out of stock`}</div>
      <p>${esc(p.short_description || "A quality uniform item from Uniform Kings.")}</p>
      <form id="product-add-form"><input type="hidden" name="buy_now" value="">
        ${colours.length ? `<fieldset><legend>Colour</legend><div class="option-boxes">${colours.map((colour) => `<button type="button" class="option-box${available("colour", colour) ? "" : " disabled"}" data-colour="${esc(colour)}" ${available("colour", colour) ? "" : "disabled"}>${esc(colour)}</button>`).join("")}</div></fieldset>` : ""}
        ${sizes.length ? `<fieldset><legend>Size <a href="/size-guide" class="size-guide-link">${icon("ruler")} Size guide</a></legend><div class="option-boxes">${sizes.map((size) => `<button type="button" class="option-box${available("size", size) ? "" : " disabled"}" data-size="${esc(size)}" ${available("size", size) ? "" : "disabled"}>${esc(size)}</button>`).join("")}</div></fieldset>` : ""}
        ${p.allow_personalisation ? `<fieldset class="personalisation"><legend>Personalisation <small>+${money(p.personalisation_fee)} per item</small></legend><select name="personalisation_type"><option value="">No personalisation</option>${personalisationOptions.map((option) => `<option>${esc(option)}</option>`).join("")}</select><input name="personalisation_text" placeholder="Name, admission number or logo note" maxlength="60"></fieldset>` : ""}
        <div class="selected-options" aria-live="polite">Choose the options you need.</div>
        <div class="buy-row"><input class="quantity-visible" name="quantity" type="number" min="1" max="50" value="1" aria-label="Quantity"><button class="btn primary" ${inStock ? "" : "disabled"}>${icon("bag-shopping")} Add to cart</button></div>
        <div class="buy-row secondary"><button type="button" class="btn dark" data-buy-now ${inStock ? "" : "disabled"}>${icon("bolt")} Buy now</button><button type="button" class="btn ghost wish-inline${wishlistIds().has(+p.id) ? " on" : ""}" data-wish="${p.id}"><i class="fa-${wishlistIds().has(+p.id) ? "solid" : "regular"} fa-heart"></i> ${wishlistIds().has(+p.id) ? "Saved" : "Add to wishlist"}</button></div>
      </form>
      ${inStock ? "" : `<form id="restock-form" class="restock"><label>Email me when this is back in stock<input type="email" name="email" required value="${esc(me?.email || "")}" placeholder="your@email.com"></label><select name="variant_id" required><option value="">Which option?</option>${p.variants.map((v) => `<option value="${v.id}">${esc([v.size, v.colour].filter(Boolean).join(" · ") || "Standard")}</option>`).join("")}</select><button class="btn ghost">Notify me</button></form>`}
      <div class="share"><b>Share this product</b><button data-share>${icon("share-nodes")} Share link</button></div>
      <div class="assurances"><div>${icon("truck")}<span><b>Delivery and collection</b><small>Countrywide courier, home delivery, school delivery or shop collection. <a href="/delivery">See delivery information</a>.</small></span></div><div>${icon("rotate-left")}<span><b>Exchanges within 7 days</b><small>Unworn items with tags can be exchanged for another size. <a href="/returns">Read the policy</a>.</small></span></div><div>${icon("shield-halved")}<span><b>Secure checkout</b><small>M-Pesa, card, bank transfer, cash on delivery or pay on collection.</small></span></div></div>
    </section>
  </div>
  <section class="description"><h2>Product details</h2><p>${esc(p.description || p.short_description || "More product information will be provided by the store team.")}</p><ul class="spec-list">${[["Product code", p.sku],["Category", p.category_name],["School", p.school_name],["Material", p.material],["Gender", p.gender],["Age group", p.age_group],["Brand", p.brand]].filter(([, value]) => value).map(([label, value]) => `<li><span>${esc(label)}</span><b>${esc(value)}</b></li>`).join("")}</ul>${p.size_guide ? `<h3>Size guide</h3><p>${esc(p.size_guide)}</p>` : ""}</section>
  <section class="reviews" id="reviews"><h2>Customer reviews ${stars(p.rating_average, p.rating_count)}</h2>
    ${p.reviews.length ? `<div class="review-list">${p.reviews.map((review) => `<article class="review-card"><div class="review-head"><b>${esc(review.customer_name)}</b>${review.is_verified ? `<span class="verified">${icon("circle-check")} Verified purchase</span>` : ""}</div><div class="review-stars">${[1,2,3,4,5].map((step) => `<i class="fa-${step <= review.rating ? "solid" : "regular"} fa-star"></i>`).join("")}</div>${review.title ? `<b>${esc(review.title)}</b>` : ""}<p>${esc(review.body || "")}</p><small>${new Date(review.created_at).toLocaleDateString("en-KE")}</small></article>`).join("")}</div>` : '<p class="info-lead">No reviews yet. Be the first to tell other parents how this item fits.</p>'}
    ${me ? `<form id="review-form" class="review-form"><h3>Write a review</h3><label>Your rating<select name="rating" required><option value="">Choose</option>${[5,4,3,2,1].map((value) => `<option value="${value}">${value} star${value === 1 ? "" : "s"}</option>`).join("")}</select></label><label>Title<input name="title" maxlength="160" placeholder="Fits well and washes nicely"></label><label>Your review<textarea name="body" rows="4" maxlength="2000"></textarea></label><button class="btn primary">Submit review</button></form>` : '<p><a class="btn ghost" href="/login">Sign in to write a review</a></p>'}
  </section>
  ${p.related?.length ? `<section class="section"><div class="section-head"><div><span class="eyebrow">You may also need</span><h2>Related products</h2></div></div><div class="products">${p.related.map(productCard).join("")}</div></section>` : ""}
  </main>${footer()}${chatWidget()}`;
}

/* ---------- Cart ---------- */
function cartPage() {
  const cart = getCart();
  const saved = savedItems();
  const coupon = storedCoupon();
  const subtotal = cartSubtotal();
  const discount = coupon ? +coupon.discount || 0 : 0;
  setSeo({ title: "Your Cart | Uniform Kings", description: "Review the uniform items in your cart before checkout.", path: "/cart", robots: "noindex,nofollow" });
  return `${header()}<main class="wrap cart-page"><div class="crumb">Home / Cart</div><h1>Your shopping cart</h1>${cart.length ? `<div class="cart-grid"><div class="cart-items">${cart.map((item) => `<article><div class="cart-img">${item.image ? `<img src="${asset(item.image)}" alt="${esc(item.name)}">` : icon("shirt")}</div><div class="cart-info"><a href="/product/${esc(item.slug)}"><b>${esc(item.name)}</b></a><small>${esc([item.size, item.colour].filter(Boolean).join(" · ") || "Standard")}</small>${item.personalisation ? `<small class="personal-note">${icon("pen")} ${esc(item.personalisation)} (+${money(item.personalisation_fee)})</small>` : ""}<span>${money(item.price + (+item.personalisation_fee || 0))} each</span></div><div class="qty"><button data-line-qty="-1" data-line="${esc(lineKey(item))}" aria-label="Reduce quantity">−</button><b>${item.quantity}</b><button data-line-qty="1" data-line="${esc(lineKey(item))}" aria-label="Increase quantity">+</button></div><div class="line-total">${money((item.price + (+item.personalisation_fee || 0)) * item.quantity)}</div><div class="cart-line-actions"><button class="link-btn" data-save-later="${esc(lineKey(item))}">${icon("heart")} Save for later</button><button class="remove" data-line-remove="${esc(lineKey(item))}" aria-label="Remove">${icon("trash")}</button></div></article>`).join("")}</div>
  <aside class="summary"><h2>Order summary</h2><div><span>Subtotal</span><b>${money(subtotal)}</b></div>${cartPersonalisation() ? `<div><span>Personalisation</span><b>${money(cartPersonalisation())}</b></div>` : ""}${coupon ? `<div class="discount-line"><span>Discount (${esc(coupon.code)})</span><b>−${money(discount)}</b></div>` : ""}<div><span>Delivery</span><span>${coupon?.free_delivery ? "Free" : "Calculated at checkout"}</span></div><hr><div class="total"><span>Total</span><b>${money(Math.max(0, subtotal - discount))}</b></div>
  <form id="coupon-form" class="coupon-form"><label>Coupon code<input name="code" value="${esc(coupon?.code || "")}" placeholder="e.g. BACKTOSCHOOL"></label><button class="btn ghost">${coupon ? "Update" : "Apply"}</button>${coupon ? '<button type="button" class="link-btn" data-remove-coupon>Remove</button>' : ""}</form>
  <a class="btn primary" href="/checkout">Continue to checkout ${icon("arrow-right")}</a><a href="/shop">Continue shopping</a></aside></div>
  <div class="sticky-checkout"><div><small>Total</small><b>${money(Math.max(0, subtotal - discount))}</b></div><a class="btn primary" href="/checkout">Checkout</a></div>` : `<div class="empty-cart">${icon("bag-shopping")}<h2>Your cart is empty</h2><p>Browse the catalogue to find uniforms and accessories.</p><a class="btn primary" href="/shop">Start shopping</a></div>`}
  ${saved.length ? `<section class="section saved-section"><div class="section-head"><div><h2>Saved for later</h2></div></div><div class="cart-items">${saved.map((item) => `<article><div class="cart-img">${item.image ? `<img src="${asset(item.image)}" alt="${esc(item.name)}">` : icon("shirt")}</div><div class="cart-info"><a href="/product/${esc(item.slug)}"><b>${esc(item.name)}</b></a><small>${esc([item.size, item.colour].filter(Boolean).join(" · ") || "Standard")}</small><span>${money(item.price)}</span></div><div class="cart-line-actions"><button class="link-btn" data-move-to-cart="${esc(lineKey(item))}">${icon("cart-plus")} Move to cart</button><button class="remove" data-drop-saved="${esc(lineKey(item))}" aria-label="Remove">${icon("trash")}</button></div></article>`).join("")}</div></section>` : ""}
  </main>${footer()}`;
}

/* ---------- Checkout ---------- */
async function checkout() {
  const cart = getCart();
  if (!cart.length) { go("/cart"); return ""; }
  const [methods, delivery] = await Promise.all([request("/checkout/methods"), request("/delivery/options").catch(() => ({ zones: [], pickups: [] }))]);
  const selected = methods.find((m) => m.is_default) || methods[0];
  const coupon = storedCoupon();
  const subtotal = cartSubtotal();
  const discount = coupon ? +coupon.discount || 0 : 0;
  setSeo({ title: "Secure Checkout | Uniform Kings", description: "Complete your uniform order.", path: "/checkout", robots: "noindex,nofollow" });
  return `${header()}<main class="wrap checkout"><div class="crumb">Cart / Checkout</div><div class="checkout-head"><span>${icon("lock")} Secure checkout</span><h1>Complete your order</h1><ol class="checkout-steps"><li class="on">Your details</li><li class="on">Delivery</li><li class="on">Payment</li><li>Confirmation</li></ol></div>
  ${methods.length ? `<form id="real-checkout-form">
    <section>
      <h2><b>1</b> Customer information</h2>
      <div class="form-grid"><label>Full name<input name="name" required value="${esc(me?.name || "")}"></label><label>Email address<input name="email" type="email" required value="${esc(me?.email || "")}"></label><label>Phone number<input name="phone" required placeholder="e.g. 0712 345 678"></label><label>School name <small>if this is a school uniform</small><input name="school_name" placeholder="Optional"></label></div>
      <h2><b>2</b> Delivery information</h2>
      <div class="form-grid"><label>Delivery method<select name="delivery_method" required><option value="">Choose one</option><option>Home delivery</option><option>School delivery</option><option>Pickup point</option><option>Shop pickup</option></select></label>
      <label>Delivery county<input name="county" list="county-list" placeholder="e.g. Nairobi"><datalist id="county-list">${[...new Set(delivery.zones.map((zone) => zone.county).filter(Boolean))].map((county) => `<option>${esc(county)}</option>`).join("")}</datalist></label>
      <label>Town or estate<input name="town" placeholder="e.g. Westlands"></label>
      ${delivery.zones.length ? `<label>Delivery zone<select name="delivery_zone_id" id="delivery-zone"><option value="">Choose a zone</option>${delivery.zones.map((zone) => `<option value="${zone.id}" data-fee="${zone.fee}" data-free-over="${zone.free_over ?? ""}">${esc(zone.name)} — ${+zone.fee ? money(zone.fee) : "Free"}${zone.lead_time ? ` · ${esc(zone.lead_time)}` : ""}</option>`).join("")}</select></label>` : ""}
      ${delivery.pickups.length ? `<label>Pickup point <small>if collecting</small><select name="pickup_location"><option value="">Not collecting</option>${delivery.pickups.map((point) => `<option>${esc(point.name)}${point.address ? ` — ${esc(point.address)}` : ""}</option>`).join("")}</select></label>` : ""}
      <label class="full">Exact delivery location or collection notes<textarea name="address" required rows="3"></textarea></label></div>
      <h2><b>3</b> Payment</h2>
      <div class="methods">${methods.map((m) => `<label><input type="radio" name="checkout_method" value="${m.code}" data-method-name="${esc(m.name)}" ${m.code === selected.code ? "checked" : ""}><span>${icon(m.code === "whatsapp" ? "comment-dots" : m.code === "mpesa" ? "mobile-screen-button" : m.code === "bank" ? "building-columns" : "wallet")}<b>${esc(m.name)}${m.is_default ? " <small>(recommended)</small>" : ""}</b><small>${esc(m.instructions || "")}</small></span></label>`).join("")}</div>
      <label class="full">Order notes <small>optional</small><textarea name="notes" rows="2"></textarea></label>
    </section>
    <aside class="summary"><h2>Your order</h2>${cart.map((i) => `<div><span>${esc(i.name)} ${[i.size, i.colour].filter(Boolean).length ? `(${esc([i.size, i.colour].filter(Boolean).join(", "))})` : ""} × ${i.quantity}${i.personalisation ? `<br><small>${esc(i.personalisation)}</small>` : ""}</span><b>${money((i.price + (+i.personalisation_fee || 0)) * i.quantity)}</b></div>`).join("")}<hr>
    <div><span>Subtotal</span><b>${money(subtotal)}</b></div>${discount ? `<div class="discount-line"><span>Discount (${esc(coupon.code)})</span><b>−${money(discount)}</b></div><input type="hidden" name="coupon_code" value="${esc(coupon.code)}">` : ""}
    <div><span>Delivery</span><b id="delivery-fee-line">${coupon?.free_delivery ? "Free" : "Choose a zone"}</b></div>
    <div class="total"><span>Total</span><b id="checkout-total">${money(Math.max(0, subtotal - discount))}</b></div>
    <button class="btn primary" id="checkout-start">Continue with ${esc(selected.name)}</button><small>You will see the full amount before paying. Your details are sent over a secure connection.</small></aside></form>` : '<div class="empty wide">Checkout is temporarily unavailable because the store has not enabled a payment or ordering method yet.</div>'}</main>${footer()}${chatWidget()}`;
}

/* ---------- Customer account ---------- */
const ACCOUNT_SECTIONS = [
  ["overview", "gauge", "Overview"],
  ["orders", "box", "My orders"],
  ["children", "children", "Child profiles"],
  ["wishlist", "heart", "Wishlist"],
  ["returns", "rotate-left", "Returns & exchanges"],
  ["profile", "user", "Profile & password"],
];

async function account() {
  if (!me) return authPage("login");
  const section = new URLSearchParams(location.search).get("section") || "overview";
  setSeo({ title: "My Account | Uniform Kings", description: "Your Uniform Kings orders, wishlist, child profiles and exchange requests.", path: "/account", robots: "noindex,nofollow" });
  const side = `<aside><div class="avatar">${esc(me.name[0])}</div><h3>${esc(me.name)}</h3><span>${esc(me.email)}</span>${ACCOUNT_SECTIONS.map(([key, glyph, label]) => `<a class="${section === key ? "active" : ""}" href="/account?section=${key}">${icon(glyph)} ${esc(label)}</a>`).join("")}<a href="/track">${icon("truck-fast")} Track an order</a><button id="logout">${icon("right-from-bracket")} Sign out</button></aside>`;
  let body = "";
  if (section === "orders") {
    const orders = await request("/account/orders");
    body = `<span class="eyebrow">Order history</span><h1>My orders</h1>${orders.length ? `<div class="account-orders">${orders.map((order) => `<article class="account-order"><div><b>${esc(order.order_number)}</b><small>${new Date(order.created_at).toLocaleDateString("en-KE")} · ${order.items_count || ""}</small></div><div><span class="status-pill ${["cancelled","refunded"].includes(order.status) ? "bad" : "good"}">${esc(String(order.status).replaceAll("_", " "))}</span></div><div><b>${money(order.total)}</b></div><div class="order-actions"><a class="btn ghost" href="/track?order=${encodeURIComponent(order.order_number)}">Track</a><button class="btn ghost" data-receipt="${esc(order.order_number)}">${icon("file-arrow-down")} Receipt</button><button class="btn ghost" data-reorder="${esc(order.order_number)}">${icon("rotate-right")} Repeat order</button></div></article>`).join("")}</div>` : '<div class="empty wide">You have not placed an order yet. <a href="/shop">Start shopping</a>.</div>'}`;
  } else if (section === "wishlist") {
    const items = await request("/wishlist");
    window.__wishlistIds = new Set(items.map((item) => +item.id));
    body = `<span class="eyebrow">Saved items</span><h1>My wishlist</h1>${items.length ? `<div class="products account-products">${items.map(productCard).join("")}</div>` : '<div class="empty wide">Tap the heart on any product to save it here.</div>'}`;
  } else if (section === "children") {
    const [children, filters] = await Promise.all([request("/account/children"), request("/filters")]);
    body = `<span class="eyebrow">Faster reordering</span><h1>Child profiles</h1><p class="account-lead">Save each child's school, class and sizes so next term's uniform takes a minute to order.</p>
    <div class="child-cards">${children.map((child) => `<article class="child-card"><b>${esc(child.name)}</b><small>${esc(child.school_name || "School not set")}${child.grade ? ` · ${esc(child.grade)}` : ""}</small><div class="child-sizes">${[["Clothing", child.clothing_size],["Shoes", child.shoe_size],["Gender", child.gender]].filter(([, value]) => value).map(([label, value]) => `<span>${esc(label)}: <b>${esc(value)}</b></span>`).join("")}</div><div class="child-actions">${child.school_slug ? `<a class="btn ghost" href="/school/${esc(child.school_slug)}">Shop this uniform</a>` : ""}<button class="link-btn" data-remove-child="${child.id}">Remove</button></div></article>`).join("")}</div>
    <form id="child-form" class="child-form"><h3>Add a child</h3><div class="form-grid"><label>Child's name<input name="name" required></label><label>School<select name="school_id"><option value="">Not listed</option>${filters.schools.map((school) => `<option value="${school.id}">${esc(school.name)}</option>`).join("")}</select></label><label>Class or grade<input name="grade" placeholder="e.g. Grade 4"></label><label>Gender<select name="gender"><option value="">Not specified</option><option>Boy</option><option>Girl</option></select></label><label>Clothing size<input name="clothing_size" placeholder="e.g. Age 9–10"></label><label>Shoe size<input name="shoe_size" placeholder="e.g. UK 3"></label></div><button class="btn primary">Save child profile</button></form>`;
  } else if (section === "returns") {
    const [requests, orders] = await Promise.all([request("/account/returns"), request("/account/orders")]);
    body = `<span class="eyebrow">After your order</span><h1>Returns and exchanges</h1><p class="account-lead">Unworn items with tags can be exchanged or returned within 7 days. Personalised items cannot be returned unless faulty.</p>
    ${requests.length ? `<div class="account-orders">${requests.map((item) => `<article class="account-order"><div><b>${esc(item.reference)}</b><small>${esc(item.order_number)} · ${esc(item.request_type)}</small></div><div><span class="status-pill ${item.status === "rejected" ? "bad" : "good"}">${esc(item.status)}</span></div><div><small>${esc(item.reason)}</small></div><div>${item.admin_notes ? `<small>${esc(item.admin_notes)}</small>` : ""}</div></article>`).join("")}</div>` : ""}
    <form id="return-form" class="child-form"><h3>Request an exchange or return</h3><div class="form-grid"><label>Order<select name="order_number" required><option value="">Choose an order</option>${orders.map((order) => `<option>${esc(order.order_number)}</option>`).join("")}</select></label><label>Request type<select name="request_type"><option value="exchange">Exchange for another size</option><option value="return">Return for a refund</option></select></label><label>Reason<input name="reason" required placeholder="e.g. the size is too small"></label><label>Preferred replacement size<input name="preferred_size" placeholder="e.g. Age 11–12"></label><label>Product condition<select name="item_condition"><option>Unworn with tags</option><option>Unworn without tags</option><option>Faulty</option><option>Wrong item supplied</option></select></label><label>Photo <small>optional, maximum 2 MB</small><input type="file" name="image" accept="image/*"></label><label class="full">More details<textarea name="details" rows="3"></textarea></label></div><button class="btn primary">Send request</button></form>`;
  } else if (section === "profile") {
    body = `<span class="eyebrow">Your details</span><h1>Profile and password</h1>
    <form id="profile-form" class="child-form"><h3>Contact details</h3><div class="form-grid"><label>Full name<input name="name" required value="${esc(me.name)}"></label><label>Email address<input value="${esc(me.email)}" disabled></label><label>Phone number<input name="phone" placeholder="e.g. 0712 345 678"></label></div><button class="btn primary">Save details</button></form>
    <form id="password-form" class="child-form"><h3>Change password</h3><div class="form-grid"><label>Current password<input type="password" name="current_password" required autocomplete="current-password"></label><label>New password<input type="password" name="password" minlength="8" required autocomplete="new-password"></label></div><button class="btn primary">Change password</button></form>`;
  } else {
    const [orders, children] = await Promise.all([request("/account/orders").catch(() => []), request("/account/children").catch(() => [])]);
    const recent = orders.slice(0, 3);
    body = `<span class="eyebrow">Welcome back</span><h1>Hello, ${esc(me.name.split(" ")[0])}</h1><p class="account-lead">Everything about your uniform orders in one place.</p>
    <div class="account-tiles"><a href="/account?section=orders">${icon("box")}<b>${orders.length}</b><span>Orders</span></a><a href="/account?section=children">${icon("children")}<b>${children.length}</b><span>Child profiles</span></a><a href="/account?section=wishlist">${icon("heart")}<b>${wishlistIds().size}</b><span>Saved items</span></a><a href="/track">${icon("truck-fast")}<b>${icon("arrow-right")}</b><span>Track an order</span></a></div>
    ${recent.length ? `<h2>Recent orders</h2><div class="account-orders">${recent.map((order) => `<article class="account-order"><div><b>${esc(order.order_number)}</b><small>${new Date(order.created_at).toLocaleDateString("en-KE")}</small></div><div><span class="status-pill good">${esc(String(order.status).replaceAll("_", " "))}</span></div><div><b>${money(order.total)}</b></div><div class="order-actions"><a class="btn ghost" href="/track?order=${encodeURIComponent(order.order_number)}">Track</a><button class="btn ghost" data-reorder="${esc(order.order_number)}">Repeat</button></div></article>`).join("")}</div>` : ""}
    ${children.length ? `<h2>Shop for your children</h2><div class="chips">${children.filter((child) => child.school_slug).map((child) => `<a href="/school/${esc(child.school_slug)}">${icon("school")} ${esc(child.name)} · ${esc(child.school_name)}</a>`).join("")}</div>` : ""}`;
  }
  return `${header()}<main class="wrap account">${side}<section>${body}</section></main>${footer()}${chatWidget()}`;
}

/* ---------- Home page additions ---------- */
async function storefrontHome() {
  const html = await managedHome();
  let extras = "";
  try { extras = await homeExtras(); } catch {}
  return html.includes("</main>") ? html.replace("</main>", `${extras}</main>`) : html + extras;
}

async function homeExtras() {
  const [data, schools] = await Promise.all([request("/catalog/home"), request("/schools").catch(() => ({ schools: [], locations: [], types: [] }))]);
  const recent = recentSchools();
  const popular = schools.schools.filter((school) => school.is_featured).slice(0, 6);
  const benefits = [["gem","Quality materials","Made for busy school days and professional teams."],["palette","Correct school colours","Approved items in the colours each school expects."],["ruler","Easy size selection","Clear sizes plus a full size guide and advice."],["shield-halved","Secure online payment","M-Pesa, card, bank transfer and more."],["truck-fast","Countrywide delivery","Nairobi delivery or courier to every county."],["layer-group","School-approved sets","Buy the full uniform in one order."],["rotate-left","Easy exchanges","Swap a size within 7 days."],["building","Bulk and corporate orders","Branded uniforms for teams of any size."]];
  const offers = [["bag-shopping","Back-to-school offers","Term-opening prices on everyday uniform items.","/shop?offer=1"],["layer-group","New term packages","Complete uniform sets at a package price.","/packages"],["truck-fast","Free delivery offers","Free delivery on qualifying orders in selected zones.","/delivery"],["users","Bulk purchase discounts","Better pricing for schools, teams and companies.","/bulk-orders"],["handshake","New school partnerships","More approved school uniform pages each term.","/schools"],["tags","Clearance sales","Last sizes and discontinued lines while stock lasts.","/shop?offer=1"]];
  return `
  <section class="section finder-section"><div class="wrap"><div class="finder-card"><div><span class="eyebrow">Find your school</span><h2>Shop the exact uniform your school approves</h2><p>Search by school name, or filter by county and school type, and open a page that shows only approved items.</p></div>
  <form class="school-search" action="/schools"><label class="grow">${icon("magnifying-glass")}<input name="q" placeholder="Search for your school"></label><label><select name="location"><option value="">All locations</option>${schools.locations.map((item) => `<option>${esc(item)}</option>`).join("")}</select></label><label><select name="type"><option value="">Primary, junior, secondary or college</option>${schools.types.map((item) => `<option>${esc(item)}</option>`).join("")}</select></label><button class="btn primary">Find uniforms</button></form>
  ${recent.length ? `<div class="chips"><span class="chip-label">Recently viewed</span>${recent.map((item) => `<a href="/school/${esc(item.slug)}">${esc(item.name)}</a>`).join("")}</div>` : ""}
  ${popular.length ? `<div class="chips"><span class="chip-label">Popular schools</span>${popular.map((school) => `<a href="/school/${esc(school.slug)}">${esc(school.name)}</a>`).join("")}</div>` : ""}
  <a class="all-schools" href="/schools">Browse all schools ${icon("arrow-right")}</a></div></div></section>
  ${data.schools?.length ? `<section class="section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">Partner schools</span><h2>Featured schools</h2></div><a href="/schools">All schools ${icon("arrow-right")}</a></div><div class="school-cards">${data.schools.map((school) => `<article class="school-card"><div class="school-logo">${school.logo_path ? `<img loading="lazy" src="${asset(school.logo_path)}" alt="${esc(school.name)} logo">` : icon("school")}</div><div><b>${esc(school.name)}</b><small>${icon("location-dot")} ${esc(school.location || "Kenya")}</small></div><a class="btn ghost" href="/school/${esc(school.slug)}">View uniform</a></article>`).join("")}</div></div></section>` : ""}
  ${data.packages?.length ? `<section class="section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">One order, the whole term</span><h2>Complete uniform sets</h2></div><a href="/packages">All sets ${icon("arrow-right")}</a></div><div class="package-cards">${data.packages.map((pack) => `<a class="package-card" href="/package/${esc(pack.slug)}"><b>${esc(pack.name)}</b>${pack.school_name ? `<em>${icon("school")} ${esc(pack.school_name)}</em>` : ""}<small>${esc(pack.description || "Choose a size for every item and add the set in one step.")}</small>${+pack.discount_percent ? `<span class="pill">Save ${(+pack.discount_percent).toFixed(0)}%</span>` : ""}<span class="btn ghost">Build this set</span></a>`).join("")}</div></div></section>` : ""}
  <section class="section why-section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">Why parents choose us</span><h2>Why choose Uniform Kings</h2></div></div><div class="benefit-grid">${benefits.map(([glyph, title, text]) => `<div>${icon(glyph)}<b>${esc(title)}</b><p>${esc(text)}</p></div>`).join("")}</div></div></section>
  <section class="section offers-section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">Offers and promotions</span><h2>Ways to save this term</h2></div><a href="/shop?offer=1">See offers ${icon("arrow-right")}</a></div><div class="offer-grid">${offers.map(([glyph, title, text, link]) => `<a href="${link}">${icon(glyph)}<b>${esc(title)}</b><p>${esc(text)}</p></a>`).join("")}</div></div></section>
  ${data.reviews?.length ? `<section class="section reviews-section"><div class="wrap"><div class="section-head"><div><span class="eyebrow">Customer reviews</span><h2>What parents say</h2></div></div><div class="review-list">${data.reviews.map((review) => `<article class="review-card"><div class="review-stars">${[1,2,3,4,5].map((step) => `<i class="fa-${step <= review.rating ? "solid" : "regular"} fa-star"></i>`).join("")}</div>${review.title ? `<b>${esc(review.title)}</b>` : ""}<p>${esc(review.body || "")}</p><div class="review-head"><b>${esc(review.customer_name)}</b>${review.is_verified ? `<span class="verified">${icon("circle-check")} Verified</span>` : ""}</div><small><a href="/product/${esc(review.product_slug)}">${esc(review.product_name)}</a></small></article>`).join("")}</div></div></section>` : ""}
  <section class="section newsletter-section"><div class="wrap newsletter-card"><div><span class="eyebrow">Stay in the loop</span><h2>New stock, term offers and school updates</h2><p>Subscribe for new stock alerts, back-to-school offers, school uniform updates and special discounts.</p></div><form id="newsletter-form-home" class="newsletter"><label>Email address<input name="email" type="email" required placeholder="your@email.com"></label><button class="btn primary">Subscribe</button></form></div></section>`;
}

/* ---------- Event handling for the new pages ---------- */
async function toggleWishlist(productId, button) {
  if (!me) { toast("Sign in to save items to your wishlist.", "error"); return go("/login"); }
  const ids = wishlistIds(), saved = ids.has(+productId);
  try {
    if (saved) { await request(`/wishlist/${productId}`, { method: "DELETE" }); ids.delete(+productId); toast("Removed from your wishlist."); }
    else { await request("/wishlist", { method: "POST", body: JSON.stringify({ product_id: +productId }) }); ids.add(+productId); toast("Saved to your wishlist."); }
    document.querySelectorAll(`[data-wish="${productId}"]`).forEach((element) => {
      const on = ids.has(+productId);
      element.classList.toggle("on", on);
      const heart = `<i class="fa-${on ? "solid" : "regular"} fa-heart"></i>`;
      element.innerHTML = element.classList.contains("wish-inline") ? `${heart} ${on ? "Saved" : "Add to wishlist"}` : heart;
    });
    if (location.pathname === "/wishlist" || new URLSearchParams(location.search).get("section") === "wishlist") render();
  } catch (error) { toast(error.message, "error"); }
}

document.addEventListener("click", async (event) => {
  const wish = event.target.closest("[data-wish]");
  if (wish) { event.preventDefault(); return toggleWishlist(wish.dataset.wish, wish); }

  const buyNow = event.target.closest("[data-buy-now]");
  if (buyNow) { const form = document.querySelector("#product-add-form"); if (form) { form.buy_now.value = "1"; form.requestSubmit(); } return; }

  const zoom = event.target.closest("[data-open-zoom]");
  if (zoom) {
    const source = document.querySelector("#main-product-image")?.src;
    if (!source) return;
    const overlay = document.createElement("div");
    overlay.className = "zoom-overlay";
    overlay.innerHTML = `<button aria-label="Close">${icon("xmark")}</button><img src="${source}" alt="">`;
    overlay.addEventListener("click", () => overlay.remove());
    document.body.append(overlay);
    return;
  }

  const lineQty = event.target.closest("[data-line-qty]");
  if (lineQty) {
    const cart = getCart(), item = cart.find((entry) => lineKey(entry) === lineQty.dataset.line);
    if (item) { item.quantity = Math.max(1, Math.min(item.stock || 50, item.quantity + +lineQty.dataset.lineQty)); saveCart(cart); render(); }
    return;
  }
  const lineRemove = event.target.closest("[data-line-remove]");
  if (lineRemove) { saveCart(getCart().filter((entry) => lineKey(entry) !== lineRemove.dataset.lineRemove)); render(); return; }
  const saveLater = event.target.closest("[data-save-later]");
  if (saveLater) {
    const cart = getCart(), item = cart.find((entry) => lineKey(entry) === saveLater.dataset.saveLater);
    if (item) { setSavedItems([...savedItems().filter((entry) => lineKey(entry) !== lineKey(item)), item]); saveCart(cart.filter((entry) => lineKey(entry) !== lineKey(item))); toast("Moved to saved for later."); render(); }
    return;
  }
  const moveToCart = event.target.closest("[data-move-to-cart]");
  if (moveToCart) {
    const item = savedItems().find((entry) => lineKey(entry) === moveToCart.dataset.moveToCart);
    if (item) { saveCart([...getCart(), item]); setSavedItems(savedItems().filter((entry) => lineKey(entry) !== lineKey(item))); toast("Moved back to your cart."); render(); }
    return;
  }
  const dropSaved = event.target.closest("[data-drop-saved]");
  if (dropSaved) { setSavedItems(savedItems().filter((entry) => lineKey(entry) !== dropSaved.dataset.dropSaved)); render(); return; }
  if (event.target.closest("[data-remove-coupon]")) { setStoredCoupon(null); toast("Coupon removed."); render(); return; }

  const removeChild = event.target.closest("[data-remove-child]");
  if (removeChild) { await request(`/account/children/${removeChild.dataset.removeChild}`, { method: "DELETE" }); toast("Child profile removed."); render(); return; }

  const reorder = event.target.closest("[data-reorder]");
  if (reorder) {
    try {
      const order = await request(`/account/orders/${encodeURIComponent(reorder.dataset.reorder)}`);
      let added = 0;
      for (const item of order.items) {
        if (!item.variant_id || !item.slug) continue;
        const detail = await request(`/products/${item.slug}`);
        const variant = detail.variants.find((option) => option.id === item.variant_id && option.stock > 0) || detail.variants.find((option) => option.size === item.size && option.colour === item.colour && option.stock > 0);
        if (variant) { addCartLine(detail, variant, item.quantity, item.personalisation || ""); added++; }
      }
      toast(added ? `${added} item${added === 1 ? "" : "s"} added to your cart. Check the sizes before checkout.` : "Those items are no longer available.", added ? "success" : "error");
      if (added) go("/cart");
    } catch (error) { toast(error.message, "error"); }
    return;
  }

  const receipt = event.target.closest("[data-receipt]");
  if (receipt) { toast("Opening your receipt…"); window.open(`${API}/admin/orders/${encodeURIComponent(receipt.dataset.receipt)}/pdf`, "_blank", "noopener"); return; }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;

  if (form.id === "product-add-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const p = window.__product;
    const buyNow = form.buy_now.value === "1"; form.buy_now.value = "";
    const sizes = [...form.querySelectorAll(".option-box.selected[data-size]")].map((button) => button.dataset.size);
    const colours = [...form.querySelectorAll(".option-box.selected[data-colour]")].map((button) => button.dataset.colour);
    const quantity = Math.max(1, +form.quantity.value || 1);
    const type = form.personalisation_type?.value || "";
    const text = String(form.personalisation_text?.value || "").trim();
    const personalisation = type ? [type, text].filter(Boolean).join(": ") : "";
    const wantedSizes = sizes.length ? sizes : [""], wantedColours = colours.length ? colours : [""];
    let added = 0;
    for (const size of wantedSizes) for (const colour of wantedColours) {
      const variant = p.variants.find((option) => (option.size || "") === size && (option.colour || "") === colour && option.stock > 0);
      if (variant) { addCartLine(p, variant, quantity, personalisation); added++; }
    }
    if (!added) return toast("Choose an available size and colour.", "error");
    toast(`${added} option${added === 1 ? "" : "s"} added to your cart.`);
    return go(buyNow ? "/checkout" : "/cart");
  }

  if (form.id === "package-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const pack = window.__package;
    let added = 0;
    for (let index = 0; index < pack.items.length; index++) {
      const variantId = +form[`variant-${index}`].value;
      const quantity = Math.max(1, +form[`qty-${index}`].value || 1);
      const item = pack.items[index];
      const variant = item.variants.find((option) => option.id === variantId);
      if (!variant) return toast(`Choose an option for ${item.name}.`, "error");
      addCartLine({ id: item.id, name: item.name, slug: item.slug, price: item.price, image_path: item.image_path }, variant, quantity);
      added++;
    }
    toast(`${added} item${added === 1 ? "" : "s"} from the set added to your cart.`);
    return go("/cart");
  }

  if (form.id === "coupon-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const code = String(new FormData(form).get("code") || "").trim();
    if (!code) { setStoredCoupon(null); return render(); }
    try {
      const result = await request("/coupons/validate", { method: "POST", body: JSON.stringify({ code, subtotal: cartSubtotal(), quantity: countCart() }) });
      setStoredCoupon(result); toast(`Coupon ${result.code} applied.`); render();
    } catch (error) { toast(error.message, "error"); }
    return;
  }

  if (form.id === "track-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const target = document.querySelector("#track-result");
    target.innerHTML = `<div class="loading-note">${icon("spinner")} Looking up your order…</div>`;
    try {
      const order = await request("/orders/track", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      target.innerHTML = trackTimeline(order);
    } catch (error) { target.innerHTML = `<div class="empty wide">${esc(error.message)}</div>`; }
    return;
  }

  if (form.id === "newsletter-form" || form.id === "newsletter-form-home") {
    event.preventDefault(); event.stopImmediatePropagation();
    try { const result = await request("/newsletter", { method: "POST", body: JSON.stringify({ email: new FormData(form).get("email"), source: location.pathname }) }); toast(result.message); form.reset(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }

  if (form.id === "contact-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const button = form.querySelector("button"); button.disabled = true;
    try { const result = await request("/contact", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); toast(result.message); form.reset(); }
    catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; }
    return;
  }

  if (form.id === "quote-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const button = form.querySelector("button"); button.disabled = true; button.innerHTML = `${icon("spinner")} Sending…`;
    try {
      const result = await request("/quotes", { method: "POST", body: new FormData(form) });
      form.innerHTML = `<div class="success-note">${icon("circle-check")}<h3>Request received</h3><p>Your reference is <b>${esc(result.reference)}</b>. Our bulk orders team will reply shortly.</p></div>`;
    } catch (error) { toast(error.message, "error"); button.disabled = false; button.innerHTML = "Send quotation request"; }
    return;
  }

  if (form.id === "review-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    try {
      const result = await request(`/products/${encodeURIComponent(location.pathname.split("/").pop())}/reviews`, { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      toast(result.message); form.reset();
    } catch (error) { toast(error.message, "error"); }
    return;
  }

  if (form.id === "restock-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    try { const result = await request("/restock-alerts", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); toast(result.message); }
    catch (error) { toast(error.message, "error"); }
    return;
  }

  if (form.id === "child-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    try { await request("/account/children", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); toast("Child profile saved."); render(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }

  if (form.id === "return-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const button = form.querySelector("button"); button.disabled = true;
    try { const result = await request("/account/returns", { method: "POST", body: new FormData(form) }); toast(`Request ${result.reference} sent.`); render(); }
    catch (error) { toast(error.message, "error"); button.disabled = false; }
    return;
  }

  if (form.id === "profile-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    try { await request("/account/profile", { method: "PATCH", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); me = await request("/auth/me"); toast("Profile updated."); render(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }

  if (form.id === "password-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    try { await request("/account/password", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) }); toast("Password changed."); form.reset(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }
}, true);

// Keep the checkout total honest as the delivery zone changes.
document.addEventListener("change", (event) => {
  if (event.target.id !== "delivery-zone") return;
  const option = event.target.selectedOptions[0];
  const coupon = storedCoupon();
  const subtotal = cartSubtotal();
  const discount = coupon ? +coupon.discount || 0 : 0;
  const freeOver = option?.dataset.freeOver ? +option.dataset.freeOver : null;
  let fee = option?.dataset.fee ? +option.dataset.fee : 0;
  if (coupon?.free_delivery || (freeOver !== null && subtotal >= freeOver)) fee = 0;
  const line = document.querySelector("#delivery-fee-line");
  if (line) line.textContent = option?.value ? (fee ? money(fee) : "Free") : "Choose a zone";
  const total = document.querySelector("#checkout-total");
  if (total) total.textContent = money(Math.max(0, subtotal - discount + fee));
});

sessionBootstrap.then(() => loadWishlist()).catch(() => {});

/* ===================================================================
   Admin screens for coupons, reviews, returns, quotations, messages,
   customers, delivery setup, uniform packages, stock movements,
   CSV import and downloadable reports.
   =================================================================== */
function adminSide(active) {
  const link = (key, href, symbol, label, badge) => `<a class="${active === key ? "active" : ""}" href="${href}">${icon(symbol)} ${label}${badge ? `<b class="side-badge">${badge}</b>` : ""}</a>`;
  const counts = window.__dashboard?.stats || {};
  return `<aside class="admin-side"><a class="admin-brand" href="/admin"><img src="/logo.jpeg"><span><b>Uniform Kings</b><small>Administration</small></span></a>
  <small>OVERVIEW</small>${link("dashboard", "/admin", "chart-pie", "Dashboard")}${link("reports", "/admin/reports", "file-csv", "Reports")}
  <small>CATALOGUE</small>${link("products", "/admin/products", "shirt", "Products")}${link("import", "/admin/import", "file-arrow-up", "Import products")}${link("categories", "/admin/categories", "border-all", "Categories")}${link("schools", "/admin/schools", "school", "Schools")}${link("packages", "/admin/packages", "layer-group", "Uniform sets")}${link("offers", "/admin/offers", "tags", "Offers")}${link("coupons", "/admin/coupons", "ticket", "Coupons")}${link("reviews", "/admin/reviews", "star", "Reviews", counts.pending_reviews)}${link("hero", "/admin/hero-images", "images", "Hero images")}
  <small>SALES</small>${link("orders", "/admin/orders", "box", "Orders")}${link("walkins", "/admin/walkins", "cash-register", "Walk-in sale")}${link("returns", "/admin/returns", "rotate-left", "Returns", counts.open_returns)}${link("quotes", "/admin/quotes", "file-invoice", "Bulk quotations", counts.new_quotes)}${link("customers", "/admin/customers", "users", "Customers")}${link("messages", "/admin/messages", "envelope", "Messages", counts.new_messages)}
  <small>OPERATIONS</small>${link("inventory", "/admin/inventory", "warehouse", "Inventory")}${link("stock", "/admin/stock", "clipboard-list", "Stock movements")}${link("delivery", "/admin/delivery", "truck-fast", "Delivery setup")}
  <small>CONFIGURATION</small>${link("checkout", "/admin/checkout", "credit-card", "Checkout options")}${link("settings", "/admin/settings", "gear", "Settings")}${me?.role === "super_admin" ? link("users", "/admin/users", "user-shield", "Team & roles") : ""}</aside>`;
}

async function adminDashboard() {
  if (!me || me.role === "customer") return authPage("login");
  const d = await request("/admin/dashboard"); window.__dashboard = d;
  const stat = (symbol, label, value) => `<article><span>${icon(symbol)}</span><small>${label}</small><b>${value}</b></article>`;
  const list = (title, rows, valueKey, format) => `<section class="quick"><h3>${title}</h3>${rows.length ? rows.map((row) => `<div><span>${esc(row.name || row.product_name || "—")}</span><b>${format(row[valueKey])}</b></div>`).join("") : '<div class="empty">No data yet.</div>'}</section>`;
  return `<div class="admin-shell">${adminSide("dashboard")}<main>${adminTop("Dashboard")}<div class="admin-content">
  <div class="admin-heading"><div><h1>Business overview</h1><p>Live store performance and operations.</p></div><span>${icon("calendar")} ${new Date().toLocaleDateString("en-KE", { dateStyle: "long" })}</span></div>
  <div class="stat-grid">
    ${stat("sack-dollar", "Total sales", money(d.stats.total_sales))}
    ${stat("coins", "Today's sales", money(d.stats.today_sales))}
    ${stat("cart-shopping", "Total orders", d.stats.total_orders)}
    ${stat("clock", "Pending payment", d.stats.pending_orders)}
    ${stat("circle-check", "Paid orders", d.stats.paid_orders)}
    ${stat("truck-fast", "Awaiting delivery", d.stats.awaiting_delivery)}
    ${stat("flag-checkered", "Completed", d.stats.completed_orders)}
    ${stat("ban", "Cancelled", d.stats.cancelled_orders)}
    ${stat("users", "Customers", d.stats.customers)}
    ${stat("shirt", "Active products", d.stats.products)}
    ${stat("triangle-exclamation", "Low stock", d.stats.low_stock)}
    ${stat("circle-xmark", "Out of stock", d.stats.out_of_stock)}
  </div>
  ${(+d.stats.new_quotes || +d.stats.open_returns || +d.stats.pending_reviews || +d.stats.new_messages) ? `<div class="admin-alerts">${+d.stats.new_quotes ? `<a href="/admin/quotes">${icon("file-invoice")} ${d.stats.new_quotes} new quotation request${+d.stats.new_quotes === 1 ? "" : "s"}</a>` : ""}${+d.stats.open_returns ? `<a href="/admin/returns">${icon("rotate-left")} ${d.stats.open_returns} return request${+d.stats.open_returns === 1 ? "" : "s"} to review</a>` : ""}${+d.stats.pending_reviews ? `<a href="/admin/reviews">${icon("star")} ${d.stats.pending_reviews} review${+d.stats.pending_reviews === 1 ? "" : "s"} awaiting approval</a>` : ""}${+d.stats.new_messages ? `<a href="/admin/messages">${icon("envelope")} ${d.stats.new_messages} unanswered message${+d.stats.new_messages === 1 ? "" : "s"}</a>` : ""}</div>` : ""}
  <div class="admin-panels"><section class="chart-card"><div><h3>Sales trend</h3><small>Paid orders over the last 14 days</small></div><canvas id="sales-chart"></canvas></section>
  <section class="chart-card"><div><h3>Monthly sales</h3><small>Paid orders over the last 12 months</small></div><canvas id="monthly-chart"></canvas></section></div>
  <div class="admin-panels three">
    ${list("Most purchased products", d.topProducts || [], "units", (value) => `${value} sold`)}
    ${list("Most active schools", d.topSchools || [], "revenue", money)}
    ${list("Best-selling categories", d.topCategories || [], "revenue", money)}
  </div>
  <div class="admin-panels"><section class="quick"><h3>Payment methods used</h3>${(d.payments || []).map((row) => `<div><span>${esc(String(row.checkout_method || "—").toUpperCase())} · ${row.orders} order${+row.orders === 1 ? "" : "s"}</span><b>${money(row.total)}</b></div>`).join("") || '<div class="empty">No payments yet.</div>'}</section>
  <section class="quick"><h3>Weekly sales</h3>${(d.weekly || []).slice(-8).map((row) => `<div><span>Week of ${new Date(row.day).toLocaleDateString("en-KE")}</span><b>${money(row.total)}</b></div>`).join("") || '<div class="empty">No sales yet.</div>'}</section></div>
  ${adminTable("Recent orders", d.recent, "orders")}</div></main></div>`;
}

async function adminReports() {
  const reports = await request("/admin/reports");
  return `<div class="admin-shell">${adminSide("reports")}<main>${adminTop("Reports")}<div class="admin-content"><div class="admin-heading"><div><h1>Reports</h1><p>Download the business records as CSV, which opens directly in Excel or Google Sheets.</p></div></div>
  <div class="report-grid">${reports.map((report) => `<article class="report-card"><b>${esc(report.label)}</b><small>Every record, newest first.</small><button class="btn primary" data-report="${esc(report.key)}">${icon("file-arrow-down")} Download CSV</button></article>`).join("")}</div></div></main></div>`;
}

async function adminCoupons() {
  const [coupons, filters] = await Promise.all([request("/admin/coupons"), request("/filters")]);
  const options = (list) => list.map((item) => `<option value="${item.id}">${esc(item.name)}</option>`).join("");
  return `<div class="admin-shell">${adminSide("coupons")}<main>${adminTop("Coupons")}<div class="admin-content"><div class="admin-heading"><div><h1>Discounts and coupons</h1><p>Percentage, fixed amount, free delivery, school, category and bulk discounts.</p></div></div>
  <form class="data-card category-editor" id="coupon-create"><div class="form-grid"><label>Coupon code<input name="code" required placeholder="BACKTOSCHOOL"></label><label>Description<input name="description" placeholder="Back to school 10% off"></label><label>Discount type<select name="discount_type"><option value="percent">Percentage</option><option value="fixed">Fixed amount</option><option value="free_delivery">Free delivery</option></select></label><label>Value<input name="value" type="number" step="0.01" min="0" value="10"></label><label>Minimum subtotal<input name="min_subtotal" type="number" step="0.01" min="0" value="0"></label><label>Minimum items<input name="min_quantity" type="number" min="0" value="0"></label><label>Only for category<select name="category_id"><option value="">Any category</option>${options(filters.categories)}</select></label><label>Only for school<select name="school_id"><option value="">Any school</option>${options(filters.schools)}</select></label><label>Starts<input name="starts_at" type="datetime-local"></label><label>Ends<input name="ends_at" type="datetime-local"></label><label>Usage limit<input name="usage_limit" type="number" min="1" placeholder="Unlimited"></label></div><button class="btn primary">${icon("plus")} Create coupon</button></form>
  <section class="data-card"><div class="data-head"><div><h3>All coupons</h3><small>${coupons.length} coupon${coupons.length === 1 ? "" : "s"}</small></div></div><div class="table-wrap"><table><thead><tr><th>Code</th><th>Type</th><th>Value</th><th>Conditions</th><th>Used</th><th>Status</th><th></th></tr></thead><tbody>${coupons.length ? coupons.map((coupon) => `<tr><td><b>${esc(coupon.code)}</b><small>${esc(coupon.description || "")}</small></td><td>${esc(coupon.discount_type.replace("_", " "))}</td><td>${coupon.discount_type === "percent" ? `${+coupon.value}%` : coupon.discount_type === "fixed" ? money(coupon.value) : "Delivery"}</td><td><small>${+coupon.min_subtotal ? `Min ${money(coupon.min_subtotal)}` : "No minimum"}${coupon.min_quantity ? ` · ${coupon.min_quantity}+ items` : ""}${coupon.category_name ? ` · ${esc(coupon.category_name)}` : ""}${coupon.school_name ? ` · ${esc(coupon.school_name)}` : ""}${coupon.ends_at ? ` · ends ${new Date(coupon.ends_at).toLocaleDateString("en-KE")}` : ""}</small></td><td>${coupon.used_count}${coupon.usage_limit ? ` / ${coupon.usage_limit}` : ""}</td><td><span class="status ${coupon.is_active ? "active" : ""}">${coupon.is_active ? "Active" : "Off"}</span></td><td><button class="table-edit" type="button" data-coupon-toggle="${coupon.id}" data-active="${coupon.is_active ? 1 : 0}">${coupon.is_active ? "Disable" : "Enable"}</button> <button class="table-edit" type="button" data-coupon-delete="${coupon.id}">${icon("trash")}</button></td></tr>`).join("") : '<tr><td colspan="7"><div class="empty">No coupons yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminReviews() {
  const reviews = await request("/admin/reviews");
  return `<div class="admin-shell">${adminSide("reviews")}<main>${adminTop("Reviews")}<div class="admin-content"><div class="admin-heading"><div><h1>Product reviews</h1><p>Approve reviews before they appear on the storefront.</p></div></div>
  <section class="data-card"><div class="table-wrap"><table><thead><tr><th>Product</th><th>Customer</th><th>Rating</th><th>Review</th><th>Status</th><th></th></tr></thead><tbody>${reviews.length ? reviews.map((review) => `<tr><td><b>${esc(review.product_name)}</b></td><td>${esc(review.customer_name)}${review.is_verified ? '<small class="verified-tag">Verified purchase</small>' : ""}</td><td>${review.rating} &#9733;</td><td><small>${esc(review.title || "")} ${esc(review.body || "")}</small></td><td><span class="status ${review.status === "published" ? "active" : ""}">${esc(review.status)}</span></td><td><button class="table-edit" type="button" data-review="${review.id}" data-status="published">Publish</button> <button class="table-edit" type="button" data-review="${review.id}" data-status="rejected">Reject</button> <button class="table-edit" type="button" data-review-delete="${review.id}">${icon("trash")}</button></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty">No reviews yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminReturns() {
  const requests = await request("/admin/returns");
  const statuses = ["requested", "approved", "rejected", "received", "completed"];
  return `<div class="admin-shell">${adminSide("returns")}<main>${adminTop("Returns")}<div class="admin-content"><div class="admin-heading"><div><h1>Returns and exchanges</h1><p>Approve or reject customer requests. The customer is emailed automatically.</p></div></div>
  <section class="data-card"><div class="table-wrap"><table><thead><tr><th>Reference</th><th>Order</th><th>Item</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead><tbody>${requests.length ? requests.map((item) => `<tr><td><b>${esc(item.reference)}</b><small>${new Date(item.created_at).toLocaleDateString("en-KE")} · ${esc(item.request_type)}</small></td><td>${esc(item.order_number)}<small>${esc(item.customer_name)} · ${esc(item.phone || "")}</small></td><td>${esc(item.product_name || "Whole order")}<small>${esc([item.size, item.colour].filter(Boolean).join(" / "))}${item.preferred_size ? ` &rarr; ${esc(item.preferred_size)}` : ""}</small></td><td><small>${esc(item.reason)}${item.details ? ` — ${esc(item.details)}` : ""}</small>${item.image_path ? `<a href="${asset(item.image_path)}" target="_blank" rel="noopener">View photo</a>` : ""}</td><td><span class="status ${item.status === "rejected" ? "" : "active"}">${esc(item.status)}</span></td><td><form data-return-form="${item.id}" class="row-form"><select name="status">${statuses.map((status) => `<option ${item.status === status ? "selected" : ""}>${status}</option>`).join("")}</select><input name="admin_notes" placeholder="Note to the customer" value="${esc(item.admin_notes || "")}"><button class="btn ghost">Save</button></form></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty">No requests yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminQuotes() {
  const quotes = await request("/admin/quotes");
  const statuses = ["new", "contacted", "quoted", "won", "closed"];
  return `<div class="admin-shell">${adminSide("quotes")}<main>${adminTop("Bulk quotations")}<div class="admin-content"><div class="admin-heading"><div><h1>Bulk and corporate quotations</h1><p>Requests from schools, companies and organisations.</p></div></div>
  <section class="data-card"><div class="table-wrap"><table><thead><tr><th>Reference</th><th>Organisation</th><th>Contact</th><th>Requirement</th><th>Status</th><th>Update</th></tr></thead><tbody>${quotes.length ? quotes.map((quote) => `<tr><td><b>${esc(quote.reference)}</b><small>${new Date(quote.created_at).toLocaleDateString("en-KE")}</small></td><td>${esc(quote.organisation)}<small>${esc(quote.organisation_type || "")}</small></td><td>${esc(quote.contact_person)}<small>${esc(quote.phone)} · ${esc(quote.email)}</small></td><td><small>${esc(quote.uniform_type || "—")}${quote.quantity ? ` · ${quote.quantity} items` : ""}${quote.preferred_colours ? ` · ${esc(quote.preferred_colours)}` : ""}${quote.delivery_date ? ` · by ${new Date(quote.delivery_date).toLocaleDateString("en-KE")}` : ""}${quote.branding ? `<br>${esc(quote.branding)}` : ""}</small>${quote.attachment_path ? `<a href="${asset(quote.attachment_path)}" target="_blank" rel="noopener">View artwork</a>` : ""}</td><td><span class="status ${quote.status === "won" ? "active" : ""}">${esc(quote.status)}</span></td><td><form data-quote-form="${quote.id}" class="row-form"><select name="status">${statuses.map((status) => `<option ${quote.status === status ? "selected" : ""}>${status}</option>`).join("")}</select><input name="admin_notes" placeholder="Internal note" value="${esc(quote.admin_notes || "")}"><button class="btn ghost">Save</button></form></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty">No quotation requests yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminMessages() {
  const messages = await request("/admin/messages");
  return `<div class="admin-shell">${adminSide("messages")}<main>${adminTop("Messages")}<div class="admin-content"><div class="admin-heading"><div><h1>Customer enquiries</h1><p>Messages sent from the contact page.</p></div></div>
  <section class="data-card"><div class="table-wrap"><table><thead><tr><th>From</th><th>Subject</th><th>Message</th><th>Received</th><th>Status</th><th></th></tr></thead><tbody>${messages.length ? messages.map((message) => `<tr><td><b>${esc(message.name)}</b><small>${esc(message.email)}${message.phone ? ` · ${esc(message.phone)}` : ""}</small></td><td>${esc(message.subject || "—")}</td><td><small>${esc(message.message)}</small></td><td>${new Date(message.created_at).toLocaleDateString("en-KE")}</td><td><span class="status ${message.status === "new" ? "" : "active"}">${esc(message.status)}</span></td><td><a class="table-edit" href="mailto:${esc(message.email)}">Reply</a> <button class="table-edit" type="button" data-message="${message.id}">Mark answered</button></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty">No messages yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminCustomers() {
  const query = new URLSearchParams(location.search).get("q") || "";
  const customers = await request("/admin/customers" + (query ? `?q=${encodeURIComponent(query)}` : ""));
  return `<div class="admin-shell">${adminSide("customers")}<main>${adminTop("Customers")}<div class="admin-content"><div class="admin-heading"><div><h1>Customers</h1><p>Accounts, order history, notes and access.</p></div></div>
  <form class="data-card row-form" id="customer-search"><label>${icon("magnifying-glass")}<input name="q" value="${esc(query)}" placeholder="Search by name, email or phone"></label><button class="btn primary">Search</button></form>
  <section class="data-card"><div class="data-head"><div><h3>All customers</h3><small>${customers.length} account${customers.length === 1 ? "" : "s"}</small></div><button class="btn ghost" type="button" data-report="customers">${icon("file-arrow-down")} Export CSV</button></div><div class="table-wrap"><table><thead><tr><th>Customer</th><th>Contact</th><th>Orders</th><th>Spend</th><th>Joined</th><th>Status</th><th></th></tr></thead><tbody>${customers.length ? customers.map((customer) => `<tr><td><b>${esc(customer.name)}</b><small>${esc(customer.notes || "")}</small></td><td>${esc(customer.email)}<small>${esc(customer.phone || "")}</small></td><td>${customer.orders}</td><td>${money(customer.spend)}</td><td>${new Date(customer.created_at).toLocaleDateString("en-KE")}</td><td><span class="status ${customer.status === "active" ? "active" : ""}">${esc(customer.status)}</span></td><td><button class="table-edit" type="button" data-customer-block="${customer.id}" data-status="${customer.status === "active" ? "blocked" : "active"}">${customer.status === "active" ? "Block" : "Unblock"}</button> <button class="table-edit" type="button" data-customer-note="${customer.id}">Note</button></td></tr>`).join("") : '<tr><td colspan="7"><div class="empty">No customers yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminDelivery() {
  const data = await request("/admin/delivery");
  return `<div class="admin-shell">${adminSide("delivery")}<main>${adminTop("Delivery")}<div class="admin-content"><div class="admin-heading"><div><h1>Delivery zones and pickup points</h1><p>These set the delivery fee customers see at checkout.</p></div></div>
  <form class="data-card category-editor" id="zone-create"><div class="form-grid"><label>Zone name<input name="name" required placeholder="Nairobi CBD"></label><label>County<input name="county" placeholder="Nairobi"></label><label>Towns covered<input name="towns" placeholder="CBD, Westlands, Kilimani"></label><label>Delivery fee<input name="fee" type="number" step="1" min="0" value="300"></label><label>Free delivery over<input name="free_over" type="number" step="1" min="0" placeholder="Optional"></label><label>Lead time<input name="lead_time" placeholder="1-2 working days"></label><label>Display order<input name="sort_order" type="number" value="0"></label></div><button class="btn primary">${icon("plus")} Add delivery zone</button></form>
  <section class="data-card"><div class="data-head"><div><h3>Delivery zones</h3><small>${data.zones.length} zone${data.zones.length === 1 ? "" : "s"}</small></div></div><div class="table-wrap"><table><thead><tr><th>Zone</th><th>Coverage</th><th>Fee</th><th>Free over</th><th>Lead time</th><th>Status</th><th></th></tr></thead><tbody>${data.zones.length ? data.zones.map((zone) => `<tr><td><b>${esc(zone.name)}</b></td><td><small>${esc(zone.county || "")}${zone.towns ? ` · ${esc(zone.towns)}` : ""}</small></td><td>${money(zone.fee)}</td><td>${zone.free_over === null ? "—" : money(zone.free_over)}</td><td>${esc(zone.lead_time || "—")}</td><td><span class="status ${zone.is_active ? "active" : ""}">${zone.is_active ? "Active" : "Off"}</span></td><td><button class="table-edit" type="button" data-zone-delete="${zone.id}">${icon("trash")}</button></td></tr>`).join("") : '<tr><td colspan="7"><div class="empty">No zones yet.</div></td></tr>'}</tbody></table></div></section>
  <form class="data-card category-editor" id="pickup-create"><div class="form-grid"><label>Pickup point name<input name="name" required placeholder="Uniform Kings Shop"></label><label>Address<input name="address" placeholder="Shop address"></label><label>County<input name="county"></label><label>Phone<input name="phone"></label><label>Opening hours<input name="opening_hours" placeholder="Mon-Sat, 8:30am - 6:00pm"></label><label>Display order<input name="sort_order" type="number" value="0"></label></div><button class="btn primary">${icon("plus")} Add pickup point</button></form>
  <section class="data-card"><div class="data-head"><div><h3>Pickup points</h3><small>${data.pickups.length} point${data.pickups.length === 1 ? "" : "s"}</small></div></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Address</th><th>Phone</th><th>Hours</th><th>Status</th><th></th></tr></thead><tbody>${data.pickups.length ? data.pickups.map((point) => `<tr><td><b>${esc(point.name)}</b></td><td>${esc(point.address || "—")}</td><td>${esc(point.phone || "—")}</td><td>${esc(point.opening_hours || "—")}</td><td><span class="status ${point.is_active ? "active" : ""}">${point.is_active ? "Active" : "Off"}</span></td><td><button class="table-edit" type="button" data-pickup-delete="${point.id}">${icon("trash")}</button></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty">No pickup points yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

async function adminPackages() {
  const [packages, filters, products] = await Promise.all([request("/admin/packages"), request("/filters"), request("/admin/products")]);
  const productList = (products.items || products).slice(0, 500);
  return `<div class="admin-shell">${adminSide("packages")}<main>${adminTop("Uniform sets")}<div class="admin-content"><div class="admin-heading"><div><h1>Complete uniform sets</h1><p>Bundle the items a parent needs for a full school uniform.</p></div></div>
  <form class="data-card category-editor" id="package-create"><div class="form-grid"><label>Set name<input name="name" required placeholder="Primary School Boys' Full Set"></label><label>School<select name="school_id"><option value="">Any school</option>${filters.schools.map((school) => `<option value="${school.id}">${esc(school.name)}</option>`).join("")}</select></label><label>Set discount %<input name="discount_percent" type="number" min="0" max="90" value="0"></label><label class="full">Description<textarea name="description" placeholder="Two shirts, two pairs of shorts, one sweater, one tie, two pairs of socks and a tracksuit."></textarea></label></div><button class="btn primary">${icon("plus")} Create set</button></form>
  ${packages.map((pack) => `<section class="data-card"><div class="data-head"><div><h3>${esc(pack.name)}</h3><small>${esc(pack.school_name || "Any school")} · ${pack.items.length} item${pack.items.length === 1 ? "" : "s"}${+pack.discount_percent ? ` · ${+pack.discount_percent}% off` : ""}</small></div><button class="table-edit" type="button" data-package-delete="${pack.id}">${icon("trash")} Delete set</button></div>
  <div class="table-wrap"><table><thead><tr><th>Product</th><th>Quantity</th><th>Price</th><th></th></tr></thead><tbody>${pack.items.length ? pack.items.map((item) => `<tr><td>${esc(item.name)}</td><td>${item.quantity}</td><td>${money(item.price)}</td><td><button class="table-edit" type="button" data-package-item-delete="${item.id}" data-package="${pack.id}">${icon("xmark")}</button></td></tr>`).join("") : '<tr><td colspan="4"><div class="empty">No items yet.</div></td></tr>'}</tbody></table></div>
  <form class="row-form" data-package-item="${pack.id}"><label>Add product<select name="product_id" required><option value="">Choose a product</option>${productList.map((product) => `<option value="${product.id}">${esc(product.name)}</option>`).join("")}</select></label><label>Quantity<input name="quantity" type="number" min="1" value="1"></label><button class="btn ghost">${icon("plus")} Add to set</button></form></section>`).join("") || '<section class="data-card"><div class="empty">No uniform sets yet.</div></section>'}
  </div></main></div>`;
}

async function adminStock() {
  const [movements, products] = await Promise.all([request("/admin/inventory/movements"), request("/admin/products")]);
  const productList = (products.items || products).slice(0, 500);
  return `<div class="admin-shell">${adminSide("stock")}<main>${adminTop("Stock movements")}<div class="admin-content"><div class="admin-heading"><div><h1>Stock movements</h1><p>Record restocks, damaged items and returned stock. Orders reduce stock automatically.</p></div></div>
  <form class="data-card category-editor" id="stock-adjust"><div class="form-grid"><label>Product<select name="product_id" id="stock-product" required><option value="">Choose a product</option>${productList.map((product) => `<option value="${product.id}">${esc(product.name)}</option>`).join("")}</select></label><label>Size and colour<select name="variant_id" id="stock-variant" required><option value="">Choose the product first</option></select></label><label>Change <small>use a minus sign to remove</small><input name="change_qty" type="number" required placeholder="e.g. 20 or -3"></label><label>Reason<select name="reason"><option value="restock">Restock</option><option value="damaged">Damaged stock</option><option value="returned">Returned stock</option><option value="correction">Correction</option></select></label><label>Reference<input name="reference" placeholder="Supplier note or order number"></label></div><button class="btn primary">${icon("arrow-right-arrow-left")} Record movement</button></form>
  <section class="data-card"><div class="data-head"><div><h3>Recent movements</h3><small>${movements.length} record${movements.length === 1 ? "" : "s"}</small></div><button class="btn ghost" type="button" data-report="stock">${icon("file-arrow-down")} Stock report</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>Option</th><th>Change</th><th>Reason</th><th>Reference</th><th>Staff</th></tr></thead><tbody>${movements.length ? movements.map((move) => `<tr><td>${new Date(move.created_at).toLocaleString("en-KE")}</td><td>${esc(move.product_name || "—")}</td><td>${esc([move.size, move.colour].filter(Boolean).join(" / ") || "Standard")}</td><td><b class="${move.change_qty < 0 ? "stock-down" : "stock-up"}">${move.change_qty > 0 ? "+" : ""}${move.change_qty}</b></td><td>${esc(move.reason)}</td><td>${esc(move.reference || "—")}</td><td>${esc(move.staff_name || "System")}</td></tr>`).join("") : '<tr><td colspan="7"><div class="empty">No movements recorded yet.</div></td></tr>'}</tbody></table></div></section></div></main></div>`;
}

function adminImport() {
  return `<div class="admin-shell">${adminSide("import")}<main>${adminTop("Import products")}<div class="admin-content"><div class="admin-heading"><div><h1>Import products from a spreadsheet</h1><p>Upload a CSV exported from Excel or Google Sheets. Products are created as drafts so you can check them before publishing.</p></div></div>
  <section class="data-card"><h3>Required columns</h3><p>Use this header row exactly: <code>name,sku,category,school,price,compare_price,stock,size,colour,short_description,description</code></p><ul class="tick-list"><li><b>name</b> and <b>price</b> are required; every other column is optional.</li><li><b>category</b> and <b>school</b> are matched on the name or the slug already in the system.</li><li>A row whose <b>sku</b> already exists is skipped, so the same file can be uploaded again safely.</li><li>Each row creates one size and colour option; add the rest from the product page.</li></ul>
  <form id="import-form"><label class="file-label">CSV file <small>maximum 4 MB, up to 1000 rows</small><input type="file" name="file" accept=".csv,text/csv" required></label><button class="btn primary">${icon("file-arrow-up")} Import products</button></form><div id="import-result"></div></section></div></main></div>`;
}

/* ---------- Admin actions for the new screens ---------- */
function adminDownload(key) {
  toast("Preparing your report…");
  window.open(`${API}/admin/reports/${encodeURIComponent(key)}.csv`, "_blank", "noopener");
}

document.addEventListener("click", async (event) => {
  const report = event.target.closest("[data-report]");
  if (report) { event.preventDefault(); return adminDownload(report.dataset.report); }

  const couponToggle = event.target.closest("[data-coupon-toggle]");
  if (couponToggle) {
    const coupons = await request("/admin/coupons");
    const coupon = coupons.find((item) => item.id === +couponToggle.dataset.couponToggle);
    if (!coupon) return;
    try { await request(`/admin/coupons/${coupon.id}`, { method: "PATCH", body: JSON.stringify({ ...coupon, is_active: !coupon.is_active }) }); toast("Coupon updated."); render(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }
  const couponDelete = event.target.closest("[data-coupon-delete]");
  if (couponDelete) {
    if (!confirm("Delete this coupon? Orders that already used it keep their discount.")) return;
    await request(`/admin/coupons/${couponDelete.dataset.couponDelete}`, { method: "DELETE" });
    toast("Coupon deleted."); render(); return;
  }

  const review = event.target.closest("[data-review]");
  if (review) {
    try { await request(`/admin/reviews/${review.dataset.review}`, { method: "PATCH", body: JSON.stringify({ status: review.dataset.status }) }); toast("Review updated."); render(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }
  const reviewDelete = event.target.closest("[data-review-delete]");
  if (reviewDelete) {
    if (!confirm("Delete this review?")) return;
    await request(`/admin/reviews/${reviewDelete.dataset.reviewDelete}`, { method: "DELETE" });
    toast("Review deleted."); render(); return;
  }

  const message = event.target.closest("[data-message]");
  if (message) { await request(`/admin/messages/${message.dataset.message}`, { method: "PATCH", body: JSON.stringify({ status: "answered" }) }); toast("Marked as answered."); render(); return; }

  const customerBlock = event.target.closest("[data-customer-block]");
  if (customerBlock) {
    try { await request(`/admin/customers/${customerBlock.dataset.customerBlock}`, { method: "PATCH", body: JSON.stringify({ status: customerBlock.dataset.status }) }); toast(`Customer ${customerBlock.dataset.status}.`); render(); }
    catch (error) { toast(error.message, "error"); }
    return;
  }
  const customerNote = event.target.closest("[data-customer-note]");
  if (customerNote) {
    const note = prompt("Internal note about this customer");
    if (note === null) return;
    await request(`/admin/customers/${customerNote.dataset.customerNote}`, { method: "PATCH", body: JSON.stringify({ notes: note }) });
    toast("Note saved."); render(); return;
  }

  const zoneDelete = event.target.closest("[data-zone-delete]");
  if (zoneDelete) { if (!confirm("Delete this delivery zone?")) return; await request(`/admin/delivery/zones/${zoneDelete.dataset.zoneDelete}`, { method: "DELETE" }); toast("Zone deleted."); render(); return; }
  const pickupDelete = event.target.closest("[data-pickup-delete]");
  if (pickupDelete) { if (!confirm("Delete this pickup point?")) return; await request(`/admin/delivery/pickups/${pickupDelete.dataset.pickupDelete}`, { method: "DELETE" }); toast("Pickup point deleted."); render(); return; }

  const packageDelete = event.target.closest("[data-package-delete]");
  if (packageDelete) { if (!confirm("Delete this uniform set?")) return; await request(`/admin/packages/${packageDelete.dataset.packageDelete}`, { method: "DELETE" }); toast("Set deleted."); render(); return; }
  const packageItemDelete = event.target.closest("[data-package-item-delete]");
  if (packageItemDelete) { await request(`/admin/packages/${packageItemDelete.dataset.package}/items/${packageItemDelete.dataset.packageItemDelete}`, { method: "DELETE" }); render(); return; }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  const send = async (path, method, body, message) => {
    event.preventDefault(); event.stopImmediatePropagation();
    try { await request(path, { method, body: JSON.stringify(body) }); toast(message); render(); }
    catch (error) { toast(error.message, "error"); }
  };

  if (form.id === "coupon-create") return send("/admin/coupons", "POST", Object.fromEntries(new FormData(form)), "Coupon created.");
  if (form.id === "zone-create") return send("/admin/delivery/zones", "POST", Object.fromEntries(new FormData(form)), "Delivery zone added.");
  if (form.id === "pickup-create") return send("/admin/delivery/pickups", "POST", Object.fromEntries(new FormData(form)), "Pickup point added.");
  if (form.id === "package-create") return send("/admin/packages", "POST", Object.fromEntries(new FormData(form)), "Uniform set created.");
  if (form.id === "stock-adjust") return send("/admin/inventory/adjust", "POST", Object.fromEntries(new FormData(form)), "Stock movement recorded.");

  if (form.dataset.returnForm) return send(`/admin/returns/${form.dataset.returnForm}`, "PATCH", Object.fromEntries(new FormData(form)), "Request updated and the customer notified.");
  if (form.dataset.quoteForm) return send(`/admin/quotes/${form.dataset.quoteForm}`, "PATCH", Object.fromEntries(new FormData(form)), "Quotation updated.");
  if (form.dataset.packageItem) return send(`/admin/packages/${form.dataset.packageItem}/items`, "POST", Object.fromEntries(new FormData(form)), "Item added to the set.");

  if (form.id === "customer-search") {
    event.preventDefault(); event.stopImmediatePropagation();
    const query = String(new FormData(form).get("q") || "").trim();
    return go(`/admin/customers${query ? `?${new URLSearchParams({ q: query })}` : ""}`);
  }

  if (form.id === "import-form") {
    event.preventDefault(); event.stopImmediatePropagation();
    const button = form.querySelector("button"); button.disabled = true; button.innerHTML = `${icon("spinner")} Importing…`;
    try {
      const result = await request("/admin/products/import", { method: "POST", body: new FormData(form) });
      document.querySelector("#import-result").innerHTML = `<div class="success-note">${icon("circle-check")}<h3>${esc(result.message)}</h3>${result.skipped.length ? `<p>${result.skipped.length} row${result.skipped.length === 1 ? "" : "s"} skipped: ${esc(result.skipped.slice(0, 20).join(", "))}</p>` : ""}<p><a class="btn primary" href="/admin/products">Review the imported products</a></p></div>`;
      form.reset();
    } catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; button.innerHTML = "Import products"; }
    return;
  }
}, true);

// The stock screen loads the size and colour options for the chosen product.
document.addEventListener("change", async (event) => {
  if (event.target.id !== "stock-product") return;
  const target = document.querySelector("#stock-variant");
  target.innerHTML = '<option value="">Loading…</option>';
  try {
    const detail = await request(`/admin/products/${event.target.value}`);
    const variants = detail.variants || [];
    target.innerHTML = variants.length
      ? variants.map((variant) => `<option value="${variant.id}">${esc([variant.size, variant.colour].filter(Boolean).join(" / ") || "Standard")} — ${variant.stock} in stock</option>`).join("")
      : '<option value="">This product has no options yet</option>';
  } catch { target.innerHTML = '<option value="">Could not load the options</option>'; }
});
