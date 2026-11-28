// ─── CONFIGURACIÓN ───────────────────────────────────────────────────────────
const WA_NUMBER  = "573158261632";
const SHEET_URL  = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTF7A_45x7iWTPbQse63AVIA2LEvX1G-SSi-B7jvIJ5iZrbqlNq4zQYZVJ6yajuspzBqYcsKdvVkgpH/pub?output=csv";
const CACHE_KEY  = "jprime_productos_v3";
const CACHE_MINS = 60;

const ETIQUETAS_VISIBLES = new Set([
  "kingdom", "siege", "legacy", "movieverse", "armada", "g1",
  "combiner", "3p", "cybertron", "energon", "foc", "classics", "cw", "tr",
  "gen", "potp", "aotp", "mainline", "legends", "masterpiece",
  "lego", "marvel", "off", "TV", "blokees", "novedad"
]);

// ─── ESTADO GLOBAL ────────────────────────────────────────────────────────────
let productos        = [];
let listaActual      = [];
let filtrosActivos   = new Set();
let ordenPrecio      = null; // "asc" | "desc" | null
let paginaActual     = 1;
let imagenIntervalId = null;
let mostrandoHover   = false;
const PRODUCTOS_POR_PAGINA = 30;

const contenedor    = document.getElementById("productos");
const contador      = document.getElementById("contador");
const paginacion    = document.getElementById("paginacion");
const paginacionTop = document.getElementById("paginacion-top");
const toast         = document.getElementById("toast");

// ─── UTILIDADES ───────────────────────────────────────────────────────────────

function transformarLinkDrive(url) {
  if (!url) return "";
  if (url.includes("drive.google.com")) {
    const id = url.split("/d/")[1]?.split("/")[0];
    return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w1000` : "";
  }
  return url.trim();
}

function parsearCSV(texto) {
  return texto.split("\n").slice(1).map(fila => {
    const col = fila.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
    return {
      nombre:      col[0]?.replace(/"/g, "").trim() || "",
      precio:      col[1]?.replace(/"/g, "").trim() || "",
      etiquetas:   col[2]?.replace(/"/g, "").trim() || "",
      imagen:      col[3]?.replace(/"/g, "").trim() || "",
      imagenHover: col[4]?.replace(/"/g, "").trim() || "",
      estado:      col[5]?.replace(/"/g, "").trim() || ""
    };
  }).filter(p => p.nombre);
}

function estaDisponible(producto) {
  return producto.estado?.trim().toLowerCase() === "disponible";
}

function precioNumero(p) {
  return parseFloat(p.precio.replace(/\./g, "").replace(/,/g, "").replace(/[^0-9]/g, "")) || 0;
}

function formatearPrecio(num) {
  return num.toLocaleString("es-CO");
}

function mezclarLista(arr) {
  const copia = [...arr];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function ordenarListaPorPrecio(lista) {
  if (!ordenPrecio) return mezclarLista(lista);

  return [...lista].sort((a, b) => {
    const precioA = precioNumero(a);
    const precioB = precioNumero(b);
    return ordenPrecio === "asc" ? precioA - precioB : precioB - precioA;
  });
}

// ─── CACHÉ LOCAL ──────────────────────────────────────────────────────────────

function guardarCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch (_) {}
}

function leerCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts < CACHE_MINS * 60 * 1000) return data;
  } catch (_) {}
  return null;
}

// ─── SKELETON LOADING ─────────────────────────────────────────────────────────

function mostrarSkeleton(n = 8) {
  contenedor.innerHTML = Array(n).fill(`
    <div class="card skeleton">
      <div class="skeleton-img"></div>
      <div class="skeleton-text"></div>
      <div class="skeleton-text short"></div>
      <div class="skeleton-btn"></div>
    </div>
  `).join("");
}

// ─── CARGA DESDE GOOGLE SHEETS ────────────────────────────────────────────────

async function cargarProductos() {
  const cache = leerCache();
  if (cache) {
    productos = cache;
    aplicarFiltroYOrden();
    fetchSheets(true);
    return;
  }
  mostrarSkeleton();
  await fetchSheets(false);
}

async function fetchSheets(silencioso = false) {
  // Intentar con URL directa primero, luego con proxy CORS como respaldo.
  // El proxy es necesario en algunos hostings donde el navegador bloquea
  // las redirecciones de Google Sheets por falta de cabeceras CORS intermedias.
  const URLS_A_INTENTAR = [
    SHEET_URL,
    "https://corsproxy.io/?" + encodeURIComponent(SHEET_URL),
    "https://api.allorigins.win/raw?url=" + encodeURIComponent(SHEET_URL)
  ];

  for (const url of URLS_A_INTENTAR) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.text();
      if (!data || data.trim().length === 0) throw new Error("Respuesta vacía");
      productos = parsearCSV(data);
      if (productos.length === 0) throw new Error("Sin productos en el CSV");
      guardarCache(productos);
      aplicarFiltroYOrden();
      return; // éxito — salir
    } catch (err) {
      console.warn("Falló intento con URL:", url.substring(0, 60) + "...", "|", err.message);
    }
  }

  // Todos los intentos fallaron
  if (!silencioso) {
    contenedor.innerHTML = `
      <div style="text-align:center;padding:40px;">
        <p style="color:#f66;font-size:16px;margin-bottom:8px;">
          ⚠️ No se pudo cargar el catálogo.
        </p>
        <p style="color:rgba(255,255,255,0.5);font-size:13px;">
          Verifica tu conexión a internet e intenta de nuevo.
        </p>
        <button onclick="location.reload()" style="
          margin-top:16px;padding:10px 24px;border:none;border-radius:25px;
          background:linear-gradient(45deg,#096b91,#00c6ff);color:#fff;
          font-family:inherit;font-weight:600;cursor:pointer;font-size:14px;">
          Reintentar
        </button>
      </div>`;
  }
  console.error("Error final: todos los intentos de carga fallaron.");
}

// ─── APLICAR FILTRO + ORDEN ───────────────────────────────────────────────────

function aplicarFiltroYOrden(resetPage = false) {
  if (resetPage) paginaActual = 1;
  let lista = productos.filter(estaDisponible);

  if (filtrosActivos.size > 0) {
    lista = lista.filter(p => {
      if (!p.etiquetas) return false;
      const tags = p.etiquetas.split("-").map(t => t.trim().toLowerCase()).filter(Boolean);
      return [...filtrosActivos].map(f => f.toLowerCase()).every(f => tags.includes(f));
    });
  }

  const q = document.getElementById("buscador").value.toLowerCase().trim();
  if (q) {
    lista = lista.filter(p => {
      const nombreMatch = p.nombre.toLowerCase().includes(q);
      const etiquetasMatch = p.etiquetas && p.etiquetas.split("-").some(tag => tag.trim().toLowerCase().includes(q));
      return nombreMatch || etiquetasMatch;
    });
  }

  lista = ordenarListaPorPrecio(lista);

  listaActual = lista;
  mostrarProductos(lista);
}

// ─── RENDER DE PRODUCTOS ──────────────────────────────────────────────────────

function mostrarProductos(lista) {
  const total = productos.filter(estaDisponible).length;
  const totalFiltrados = lista.length;
  const totalPaginas = Math.max(1, Math.ceil(totalFiltrados / PRODUCTOS_POR_PAGINA));
  if (paginaActual > totalPaginas) paginaActual = totalPaginas;

  const inicio = (paginaActual - 1) * PRODUCTOS_POR_PAGINA;
  const fin = inicio + PRODUCTOS_POR_PAGINA;
  const paginaLista = lista.slice(inicio, fin);

  contador.textContent = totalFiltrados === total
    ? `${total} productos`
    : `${totalFiltrados} de ${total} productos`;

  if (!paginaLista.length) {
    contenedor.innerHTML = "<p style='text-align:center;padding:40px;opacity:.6'>Sin resultados.</p>";
    if (paginacion)    paginacion.innerHTML = "";
    if (paginacionTop) paginacionTop.innerHTML = "";
    return;
  }

  contenedor.innerHTML = paginaLista.map(p => {
    const img      = transformarLinkDrive(p.imagen);
    const imgHover = transformarLinkDrive(p.imagenHover) || img;

    const tags = p.etiquetas ? p.etiquetas.split("-").map(t => t.trim().toLowerCase()).filter(Boolean) : [];
    const hasOff = tags.includes("off");
    const hasNovedad = tags.includes("novedad");
    const isMasterpiece = tags.includes("masterpiece");
    const cardClass = `card${isMasterpiece ? " masterpiece" : ""}`;
    const precioFinal = hasOff
      ? Math.round(precioNumero(p) * 0.9)
      : precioNumero(p);
    const waMsg = encodeURIComponent([
      `Quisiera comprar "${p.nombre}"`,
      `Precio: $${formatearPrecio(precioFinal)} COP`,
      img ? `Imagen: ${img}` : ""
    ].filter(Boolean).join("\n"));
    const waLink = `https://wa.me/${WA_NUMBER}?text=${waMsg}`;

    const badgesHTML = tags
      .filter(tag => ETIQUETAS_VISIBLES.has(tag))
      .map(tag => `<span class="badge ${tag === "novedad" ? "badge-novedad" : ""}">${tag}</span>`)
      .join("");

    let precioHTML;
    if (hasOff) {
      const original = precioNumero(p);
      precioHTML = `
        <p class="precio-original">$${formatearPrecio(original)}</p>
        <p class="precio-descuento">$${formatearPrecio(precioFinal)}<span class="badge-off">-10%</span></p>
      `;
    } else if (hasNovedad) {
      precioHTML = `<p>$${formatearPrecio(precioNumero(p))}</p>`;
    } else {
      precioHTML = `<p>$${formatearPrecio(precioNumero(p))}</p>`;
    }

    const tieneHover = imgHover && imgHover !== img;

    return `
      <div class="${cardClass}">
        <div class="img-container">
          <img
            src="${img}"
            data-src="${img}"
            data-large-src="${img}"
            ${tieneHover ? `data-hover-src="${imgHover}"` : ""}
            class="img-producto"
            alt="${p.nombre}"
            loading="lazy"
          >
        </div>
        <h3>${p.nombre}</h3>
        ${precioHTML}
        ${badgesHTML ? `<div class="badges">${badgesHTML}</div>` : ""}
        <div class="card-actions">
          <a href="${waLink}" target="_blank" rel="noopener noreferrer">
            <button class="btn-comprar">Comprar</button>
          </a>
        </div>
      </div>
    `;
  }).join("");

  renderPaginacion(totalPaginas);
  iniciarAlternanciaImagenes();
}

// ─── ALTERNANCIA DE IMÁGENES ──────────────────────────────────────────────────

function iniciarAlternanciaImagenes() {
  if (imagenIntervalId) clearInterval(imagenIntervalId);
  mostrandoHover = false;

  imagenIntervalId = setInterval(() => {
    mostrandoHover = !mostrandoHover;
    const imgs = document.querySelectorAll(".img-producto[data-hover-src]");
    if (!imgs.length) return;
    imgs.forEach(img => { img.style.opacity = "0"; });
    setTimeout(() => {
      imgs.forEach(img => {
        img.src = mostrandoHover ? img.dataset.hoverSrc : img.dataset.src;
        img.style.opacity = "1";
      });
    }, 600);
  }, 5000);
}

// ─── BUSCADOR ─────────────────────────────────────────────────────────────────

function buscarProducto() {
  const val = document.getElementById("buscador").value;
  document.getElementById("btn-limpiar").classList.toggle("hidden", !val);
  aplicarFiltroYOrden(true);
}

function limpiarBusqueda() {
  document.getElementById("buscador").value = "";
  document.getElementById("btn-limpiar").classList.add("hidden");
  aplicarFiltroYOrden(true);
}

// ─── PAGINACIÓN ───────────────────────────────────────────────────────────────

const GROUP_SIZE = 4;

function renderPaginacion(totalPaginas) {
  if (totalPaginas <= 1) {
    if (paginacion)    paginacion.innerHTML = "";
    if (paginacionTop) paginacionTop.innerHTML = "";
    return;
  }

  const MAX_VISIBLE = 7;
  let inicio = Math.max(1, paginaActual - Math.floor(MAX_VISIBLE / 2));
  let fin = Math.min(totalPaginas, inicio + MAX_VISIBLE - 1);

  if (fin - inicio + 1 < MAX_VISIBLE) {
    inicio = Math.max(1, fin - MAX_VISIBLE + 1);
  }

  const paginas = [];

  if (inicio > 1) {
    paginas.push(1);
    if (inicio > 2) paginas.push("ellipsis-start");
  }

  for (let i = inicio; i <= fin; i++) {
    paginas.push(i);
  }

  if (fin < totalPaginas) {
    if (fin < totalPaginas - 1) paginas.push("ellipsis-end");
    paginas.push(totalPaginas);
  }

  let html = "";
  html += `<button class="pagina-btn" data-page="${paginaActual - 1}" ${paginaActual === 1 ? "disabled" : ""}>«</button>`;

  paginas.forEach(page => {
    if (page === "ellipsis-start" || page === "ellipsis-end") {
      html += `<span class="ellipsis">…</span>`;
      return;
    }

    html += `<button class="pagina-btn${page === paginaActual ? " activo" : ""}" data-page="${page}">${page}</button>`;
  });

  html += `<button class="pagina-btn" data-page="${paginaActual + 1}" ${paginaActual === totalPaginas ? "disabled" : ""}>»</button>`;

  if (paginacion)    paginacion.innerHTML    = html;
  if (paginacionTop) paginacionTop.innerHTML = html;
}

// ─── FILTROS ──────────────────────────────────────────────────────────────────

function filtrarCategoria(categoria) {
  const key = categoria.toLowerCase();

  if (key === "all") {
    filtrosActivos.clear();
  } else {
    if (filtrosActivos.has(key)) {
      filtrosActivos.delete(key);
    } else {
      filtrosActivos.add(key);
    }
  }
  actualizarBotonesActivos();
  aplicarFiltroYOrden(true);
}

function actualizarBotonesActivos() {
  document.querySelectorAll(".filtro-btn").forEach(btn => {
    const cat = (btn.dataset.cat || "").toLowerCase();
    if (cat === "all") {
      btn.classList.toggle("activo", filtrosActivos.size === 0);
    } else {
      btn.classList.toggle("activo", filtrosActivos.has(cat));
    }
  });
}

function actualizarBotonPrecio() {
  const btn = document.getElementById("btn-precio");
  if (!btn) return;

  if (ordenPrecio === "asc") {
    btn.textContent = "Precio ↑";
    btn.classList.add("activo");
  } else if (ordenPrecio === "desc") {
    btn.textContent = "Precio ↓";
    btn.classList.add("activo");
  } else {
    btn.textContent = "Precio";
    btn.classList.remove("activo");
  }

  document.querySelectorAll(".precio-btn").forEach(option => {
    const isActive = option.dataset.orden === ordenPrecio;
    option.classList.toggle("activo", isActive);
  });
}

function cambiarOrdenPrecio(orden) {
  ordenPrecio = ordenPrecio === orden ? null : orden;
  actualizarBotonPrecio();
  aplicarFiltroYOrden(true);
}

// ─── TOAST ────────────────────────────────────────────────────────────────────

function mostrarToast(msg) {
  toast.textContent = msg;
  toast.classList.remove("hidden", "oculto");
  setTimeout(() => {
    toast.classList.add("oculto");
    setTimeout(() => toast.classList.add("hidden"), 400);
  }, 2200);
}

// ─── BOTÓN VOLVER ARRIBA ──────────────────────────────────────────────────────

function volverArriba() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function toggleBotonVolverArriba() {
  const btn = document.getElementById("btn-volver-arriba");
  const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
  if (scrollTop > 300) {
    btn.classList.add("visible");
    btn.classList.remove("hidden");
  } else {
    btn.classList.remove("visible");
    btn.classList.add("hidden");
  }
}

window.addEventListener("scroll", toggleBotonVolverArriba);

// ─── BUSCADOR STICKY ──────────────────────────────────────────────────────────

function gestionarBuscadorSticky() {
  const searchWrapper = document.querySelector(".search-wrapper");
  const filterRow     = document.querySelector(".filter-row");
  if (!searchWrapper || !filterRow) return;
  const limite = filterRow.getBoundingClientRect().bottom + window.scrollY;
  searchWrapper.classList.toggle("sticky", window.scrollY > limite);
}

window.addEventListener("scroll", gestionarBuscadorSticky);

// ─── EVENTOS DOM ──────────────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", () => {

  cargarProductos();

  const btnPrecio    = document.getElementById("btn-precio");
  const panelPrecio  = document.getElementById("precio-opciones");
  const btnFiltros   = document.getElementById("btn-filtros");
  const panelFiltros = document.getElementById("filtros-opciones");
  const btnEscalas   = document.getElementById("btn-escalas");
  const panelEscalas = document.getElementById("escalas-opciones");

  btnPrecio.addEventListener("click", e => {
    e.stopPropagation();
    panelPrecio.classList.toggle("hidden");
    panelFiltros.classList.add("hidden");
    panelEscalas.classList.add("hidden");
  });

  btnFiltros.addEventListener("click", e => {
    e.stopPropagation();
    panelFiltros.classList.toggle("hidden");
    panelPrecio.classList.add("hidden");
    panelEscalas.classList.add("hidden");
  });

  btnEscalas.addEventListener("click", e => {
    e.stopPropagation();
    panelEscalas.classList.toggle("hidden");
    panelPrecio.classList.add("hidden");
    panelFiltros.classList.add("hidden");
  });

  const btnContacto   = document.querySelector(".btn-contacto-final");
  const panelContacto = document.querySelector(".contacto-final-opciones");
  const lightbox      = document.getElementById("lightbox");
  const lightboxImg   = document.getElementById("lightbox-img");
  const lightboxName  = document.getElementById("lightbox-name");
  const lightboxPrice = document.getElementById("lightbox-price");
  const lightboxPrev  = document.getElementById("lightbox-prev");
  const lightboxNext  = document.getElementById("lightbox-next");
  const lightboxCounter = document.getElementById("lightbox-counter");
  let lightboxImages = [];
  let lightboxImageIndex = 0;

  const mostrarImagenLightbox = index => {
    lightboxImageIndex = (index + lightboxImages.length) % lightboxImages.length;
    lightboxImg.src = lightboxImages[lightboxImageIndex];
    lightboxCounter.textContent = `${lightboxImageIndex + 1} / ${lightboxImages.length}`;
  };

  btnContacto.addEventListener("click", e => {
    e.stopPropagation();
    panelContacto.classList.toggle("hidden");
  });

  const manejarPaginacion = e => {
    const btn = e.target.closest(".pagina-btn");
    if (!btn || btn.disabled) return;
    const page = Number(btn.dataset.page);
    if (!page || page === paginaActual) return;
    paginaActual = page;
    mostrarProductos(listaActual);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (paginacion)    paginacion.addEventListener("click", manejarPaginacion);
  if (paginacionTop) paginacionTop.addEventListener("click", manejarPaginacion);

  contenedor.addEventListener("click", e => {
    const imagen = e.target.closest(".img-producto");
    if (!imagen) return;
    const tarjeta = imagen.closest(".card");
    const imagenPrincipal = imagen.dataset.largeSrc || imagen.src;
    lightboxImages = [imagenPrincipal];
    if (imagen.dataset.hoverSrc && imagen.dataset.hoverSrc !== imagenPrincipal) {
      lightboxImages.push(imagen.dataset.hoverSrc);
    }
    const imagenActual = imagen.currentSrc || imagen.src;
    const indiceActual = lightboxImages.indexOf(imagenActual);
    lightboxName.textContent = tarjeta.querySelector("h3").textContent;
    lightboxPrice.replaceChildren();
    tarjeta.querySelectorAll(".precio-original, .precio-descuento").forEach(precio => {
      lightboxPrice.append(precio.cloneNode(true));
    });
    if (!lightboxPrice.childElementCount) {
      const precio = Array.from(tarjeta.children).find(elemento => elemento.tagName === "P");
      if (precio) lightboxPrice.append(precio.cloneNode(true));
    }
    lightboxPrev.classList.toggle("hidden", lightboxImages.length < 2);
    lightboxNext.classList.toggle("hidden", lightboxImages.length < 2);
    lightboxCounter.classList.toggle("hidden", lightboxImages.length < 2);
    mostrarImagenLightbox(indiceActual >= 0 ? indiceActual : 0);
    lightboxImg.alt = imagen.alt || "Imagen del producto";
    lightbox.classList.remove("hidden");
  });

  lightboxPrev.addEventListener("click", () => mostrarImagenLightbox(lightboxImageIndex - 1));
  lightboxNext.addEventListener("click", () => mostrarImagenLightbox(lightboxImageIndex + 1));

  let touchStartX = 0;
  let touchStartY = 0;
  lightboxImg.addEventListener("touchstart", e => {
    touchStartX = e.changedTouches[0].clientX;
    touchStartY = e.changedTouches[0].clientY;
  }, { passive: true });

  lightboxImg.addEventListener("touchend", e => {
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    const deltaY = e.changedTouches[0].clientY - touchStartY;
    if (lightboxImages.length < 2 || Math.abs(deltaX) < 40 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    mostrarImagenLightbox(lightboxImageIndex + (deltaX < 0 ? 1 : -1));
  }, { passive: true });

  lightbox.addEventListener("click", e => {
    if (e.target === lightbox) lightbox.classList.add("hidden");
  });

  document.getElementById("lightbox-close").addEventListener("click", () => {
    lightbox.classList.add("hidden");
  });

  document.addEventListener("keydown", e => {
    if (lightbox.classList.contains("hidden")) return;
    if (e.key === "Escape") lightbox.classList.add("hidden");
    if (e.key === "ArrowLeft" && lightboxImages.length > 1) mostrarImagenLightbox(lightboxImageIndex - 1);
    if (e.key === "ArrowRight" && lightboxImages.length > 1) mostrarImagenLightbox(lightboxImageIndex + 1);
  });

  document.addEventListener("click", e => {
    if (!btnContacto.contains(e.target) && !panelContacto.contains(e.target)) {
      panelContacto.classList.add("hidden");
    }
    if (!btnPrecio.contains(e.target) && !panelPrecio.contains(e.target)) {
      panelPrecio.classList.add("hidden");
    }
    if (!btnFiltros.contains(e.target) && !panelFiltros.contains(e.target)) {
      panelFiltros.classList.add("hidden");
    }
    if (!btnEscalas.contains(e.target) && !panelEscalas.contains(e.target)) {
      panelEscalas.classList.add("hidden");
    }
  });

});