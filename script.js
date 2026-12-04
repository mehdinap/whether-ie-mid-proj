// API endpoints and application constants.
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const CACHE_TTL = 30 * 60 * 1000;
const CACHE_PREFIX = "weather-cache:";
const RECENT_KEY = "recent-cities";
const UNIT_KEY = "temperature-unit";
const RECENT_LIMIT = 5;
// Keep this false for submission; set it to true only for offline UI testing.
const USE_SAMPLE_DATA = false;

// Weather code groups from the WMO table, defined once and reused everywhere.
const WEATHER_GROUPS = [
  { codes: [0], label: "صاف", icon: "☀️", nightIcon: "🌙" },
  { codes: [1, 2], label: "کمی ابری", icon: "🌤️", nightIcon: "☁️" },
  { codes: [3], label: "ابری", icon: "☁️" },
  { codes: [45, 48], label: "مه", icon: "🌫️" },
  { codes: [51, 53, 55, 56, 57], label: "نم‌نم باران", icon: "🌦️" },
  { codes: [61, 63, 65, 66, 67], label: "باران", icon: "🌧️" },
  { codes: [71, 73, 75, 77], label: "برف", icon: "🌨️" },
  { codes: [80, 81, 82], label: "رگبار باران", icon: "🌦️" },
  { codes: [85, 86], label: "رگبار برف", icon: "🌨️" },
  { codes: [95, 96, 99], label: "رعد و برق", icon: "⛈️" }
];

// Application state keeps the last rendered weather for unit conversion.
const state = {
  unit: "c",
  weather: null,
  isLoading: false
};

// Cached DOM references used by the rendering functions.
const elements = {
  form: document.getElementById("search-form"),
  input: document.getElementById("city-input"),
  searchButton: document.getElementById("search-button"),
  unitToggle: document.getElementById("unit-toggle"),
  recentSection: document.getElementById("recent-section"),
  recentCities: document.getElementById("recent-cities"),
  message: document.getElementById("message"),
  cityOptions: document.getElementById("city-options"),
  currentCard: document.getElementById("current-card"),
  currentCity: document.getElementById("current-city"),
  currentDescription: document.getElementById("current-description"),
  currentIcon: document.getElementById("current-icon"),
  currentTemp: document.getElementById("current-temp"),
  apparentTemp: document.getElementById("apparent-temp"),
  humidity: document.getElementById("humidity"),
  wind: document.getElementById("wind"),
  cacheNote: document.getElementById("cache-note"),
  forecastSection: document.getElementById("forecast-section"),
  forecastList: document.getElementById("forecast-list")
};

// Return the Persian description and icon for a WMO weather code.
function getWeatherInfo(code, isDay = 1) {
  const group = WEATHER_GROUPS.find((item) => item.codes.includes(code));

  if (!group) {
    return { label: "نامشخص", icon: "❓" };
  }

  return {
    label: group.label,
    icon: !isDay && group.nightIcon ? group.nightIcon : group.icon
  };
}

// Format numbers with Persian digits and the requested decimal places.
function formatNumber(value, digits = 1) {
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) {
    return "—";
  }

  return numeric.toLocaleString("fa-IR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

// Convert a Celsius value to the currently selected temperature unit.
function convertTemperature(celsius) {
  return state.unit === "f" ? (celsius * 9) / 5 + 32 : celsius;
}

// Format a Celsius value with the correct unit for the current setting.
function formatTemperature(celsius) {
  const numeric = Number(celsius);

  if (!Number.isFinite(numeric)) {
    return "—";
  }

  const unit = state.unit === "f" ? "°F" : "°C";
  return `${formatNumber(convertTemperature(numeric), 1)}${unit}`;
}

// Show a status or error message inside the page instead of using alert.
function setMessage(text, type = "") {
  elements.message.textContent = text;
  elements.message.className = type ? `message ${type}` : "message";
}

// Disable the search button while a request is in progress.
function setSearching(isSearching) {
  state.isLoading = isSearching;
  elements.searchButton.disabled = isSearching;
  elements.searchButton.textContent = isSearching ? "در حال جستجو..." : "جستجو";
}

// Build the localStorage key from coordinates rather than the typed city name.
function getCacheKey(city) {
  const latitude = Number(city.latitude).toFixed(4);
  const longitude = Number(city.longitude).toFixed(4);
  return `${CACHE_PREFIX}${latitude},${longitude}`;
}

// Read a cached forecast response for a city.
function readCache(city) {
  try {
    const raw = localStorage.getItem(getCacheKey(city));
    const parsed = raw ? JSON.parse(raw) : null;

    if (
      parsed &&
      parsed.fetchedAt &&
      parsed.data &&
      parsed.data.current &&
      parsed.data.daily
    ) {
      return parsed;
    }

    return null;
  } catch (error) {
    return null;
  }
}

// Save a forecast response together with its fetch time.
function writeCache(city, data) {
  try {
    localStorage.setItem(
      getCacheKey(city),
      JSON.stringify({ fetchedAt: Date.now(), data })
    );
  } catch (error) {
    // The page still works when storage is unavailable.
  }
}

// Describe how long ago cached data was fetched.
function formatAge(fetchedAt) {
  const minutes = Math.floor((Date.now() - fetchedAt) / 60000);
  return minutes < 1 ? "کمتر از یک دقیقه پیش" : `${formatNumber(minutes, 0)} دقیقه پیش`;
}

// Load the recent cities list from localStorage.
function loadRecentCities() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const cities = raw ? JSON.parse(raw) : [];
    return Array.isArray(cities) ? cities : [];
  } catch (error) {
    return [];
  }
}

// Check whether two city objects point to the same coordinates.
function isSameCity(first, second) {
  return getCacheKey(first) === getCacheKey(second);
}

// Store the viewed city in the five-item recent list.
function rememberCity(city) {
  const recent = loadRecentCities().filter((item) => !isSameCity(item, city));
  const savedCity = {
    id: city.id,
    name: city.name,
    country: city.country,
    admin1: city.admin1,
    latitude: city.latitude,
    longitude: city.longitude,
    timezone: city.timezone
  };

  recent.unshift(savedCity);

  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, RECENT_LIMIT)));
  } catch (error) {
    // Recent cities are optional when storage is unavailable.
  }

  renderRecentCities();
}

// Render recent city buttons below the search form.
function renderRecentCities() {
  const recent = loadRecentCities();
  elements.recentCities.innerHTML = "";

  if (recent.length === 0) {
    elements.recentSection.classList.add("hidden");
    return;
  }

  elements.recentSection.classList.remove("hidden");

  recent.forEach((city) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent-city";
    button.textContent = [city.name, city.country].filter(Boolean).join("، ");
    button.title = [city.admin1, city.country].filter(Boolean).join("، ");
    button.addEventListener("click", () => handleRecentCity(city));
    elements.recentCities.appendChild(button);
  });
}

// Load the saved temperature unit and update the toggle label.
function loadUnit() {
  try {
    const saved = localStorage.getItem(UNIT_KEY);
    state.unit = saved === "f" ? "f" : "c";
  } catch (error) {
    state.unit = "c";
  }

  updateUnitButton();
}

// Update the unit toggle button text for the active unit.
function updateUnitButton() {
  elements.unitToggle.textContent =
    state.unit === "c" ? "نمایش دما به فارنهایت" : "نمایش دما به سلسیوس";
}

// Switch between Celsius and Fahrenheit without sending a new request.
function toggleUnit() {
  state.unit = state.unit === "c" ? "f" : "c";

  try {
    localStorage.setItem(UNIT_KEY, state.unit);
  } catch (error) {
    // The current page still uses the new unit.
  }

  updateUnitButton();

  if (state.weather) {
    renderWeather(state.weather.city, state.weather.data, state.weather.meta);
  }
}

// Clear the list of city search results.
function clearCityOptions() {
  elements.cityOptions.innerHTML = "";
  elements.cityOptions.classList.add("hidden");
}

// Render the geocoding results as selectable city buttons.
function renderCityOptions(results) {
  elements.cityOptions.innerHTML = "";
  elements.cityOptions.classList.remove("hidden");

  results.forEach((city) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "city-option";

    const name = document.createElement("span");
    name.className = "city-option-name";
    name.textContent = city.name;

    const meta = document.createElement("span");
    meta.className = "city-option-meta";
    meta.textContent = [city.admin1, city.country].filter(Boolean).join("، ");

    button.append(name, meta);
    button.addEventListener("click", () => selectCity(city));
    elements.cityOptions.appendChild(button);
  });
}

// Fetch matching places from the Open-Meteo geocoding API.
async function searchCities(name) {
  const url = USE_SAMPLE_DATA
    ? "data/search.json"
    : `${GEOCODING_URL}?name=${encodeURIComponent(name)}&count=5&language=fa`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Geocoding request failed");
  }

  const data = await response.json();
  return Array.isArray(data.results) ? data.results : [];
}

// Fetch current weather and the seven-day forecast for a place.
async function fetchForecast(city) {
  const params = new URLSearchParams({
    latitude: city.latitude,
    longitude: city.longitude,
    current:
      "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "7"
  });

  const url = USE_SAMPLE_DATA
    ? "data/forecast.json"
    : `${FORECAST_URL}?${params.toString()}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Forecast request failed");
  }

  const data = await response.json();

  if (!data.current || !data.daily) {
    throw new Error("Forecast response is incomplete");
  }

  return data;
}

// Render the current weather card and the seven forecast cards.
function renderWeather(city, data, meta) {
  state.weather = { city, data, meta };

  const current = data.current;
  const info = getWeatherInfo(current.weather_code, current.is_day);

  elements.currentCard.classList.remove("hidden");
  elements.currentCard.classList.toggle("night", Number(current.is_day) === 0);
  elements.currentCity.textContent = [city.name, city.country]
    .filter(Boolean)
    .join("، ");
  elements.currentDescription.textContent = info.label;
  elements.currentIcon.textContent = info.icon;
  elements.currentTemp.textContent = formatTemperature(current.temperature_2m);
  elements.apparentTemp.textContent = formatTemperature(current.apparent_temperature);
  elements.humidity.textContent = `${formatNumber(current.relative_humidity_2m, 0)}٪`;
  elements.wind.textContent = `${formatNumber(current.wind_speed_10m, 1)} کیلومتر بر ساعت`;

  renderForecast(data.daily);
  renderCacheNote(meta);
  elements.forecastSection.classList.remove("hidden");
}

// Build the seven forecast cards from the daily arrays.
function renderForecast(daily) {
  elements.forecastList.innerHTML = "";

  const dates = Array.isArray(daily.time) ? daily.time : [];

  dates.forEach((date, index) => {
    const info = getWeatherInfo(daily.weather_code?.[index], 1);
    const dayName =
      index === 0
        ? "امروز"
        : new Date(`${date}T00:00:00`).toLocaleDateString("fa-IR", { weekday: "long" });

    const card = document.createElement("article");
    card.className = "forecast-card";

    const day = document.createElement("p");
    day.className = "forecast-day";
    day.textContent = dayName;

    const icon = document.createElement("div");
    icon.className = "forecast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = info.icon;

    const description = document.createElement("p");
    description.className = "forecast-desc";
    description.textContent = info.label;

    const temperature = document.createElement("p");
    temperature.className = "forecast-temp";
    temperature.textContent = `${formatTemperature(
      daily.temperature_2m_max?.[index]
    )} / ${formatTemperature(daily.temperature_2m_min?.[index])}`;

    const rain = document.createElement("p");
    rain.className = "forecast-rain";
    rain.textContent = `احتمال بارش: ${formatNumber(
      daily.precipitation_probability_max?.[index] ?? 0,
      0
    )}٪`;

    card.append(day, icon, description, temperature, rain);
    elements.forecastList.appendChild(card);
  });
}

// Show a note when data comes from localStorage or when stale data is used.
function renderCacheNote(meta) {
  if (!meta.fromCache) {
    elements.cacheNote.textContent = "";
    elements.cacheNote.className = "cache-note hidden";
    return;
  }

  const age = formatAge(meta.fetchedAt);
  elements.cacheNote.className = meta.stale ? "cache-note stale" : "cache-note";
  elements.cacheNote.textContent = meta.stale
    ? `داده‌ی قدیمی — این اطلاعات ${age} از حافظه موقت خوانده شده است.`
    : `این اطلاعات از حافظه موقت نمایش داده می‌شود؛ ${age} دریافت شده است.`;
}

// Load weather for a city, using fresh cache data when it is under 30 minutes old.
async function showWeatherForCity(city) {
  clearCityOptions();
  elements.cacheNote.textContent = "";
  elements.cacheNote.className = "cache-note hidden";
  setMessage("در حال دریافت وضعیت هوا...", "info");

  const cached = readCache(city);
  const cacheAge = cached ? Date.now() - cached.fetchedAt : Infinity;

  if (cached && cacheAge < CACHE_TTL) {
    renderWeather(city, cached.data, {
      fromCache: true,
      stale: false,
      fetchedAt: cached.fetchedAt
    });
    rememberCity(city);
    setMessage("");
    return;
  }

  try {
    const data = await fetchForecast(city);
    writeCache(city, data);
    renderWeather(city, data, {
      fromCache: false,
      stale: false,
      fetchedAt: Date.now()
    });
    rememberCity(city);
    setMessage("");
  } catch (error) {
    if (cached) {
      renderWeather(city, cached.data, {
        fromCache: true,
        stale: true,
        fetchedAt: cached.fetchedAt
      });
      rememberCity(city);
      setMessage("دریافت اطلاعات جدید ممکن نشد؛ داده‌ی قدیمی نمایش داده می‌شود.", "error");
    } else {
      setMessage("دریافت اطلاعات هوا ممکن نشد. لطفاً اتصال اینترنت را بررسی کنید.", "error");
    }
  }
}

// Handle choosing one of the geocoding results.
async function selectCity(city) {
  if (state.isLoading) {
    return;
  }

  setSearching(true);

  try {
    await showWeatherForCity(city);
  } finally {
    setSearching(false);
  }
}

// Handle clicking one of the recent city buttons without geocoding.
async function handleRecentCity(city) {
  if (state.isLoading) {
    return;
  }

  setSearching(true);
  setMessage("");

  try {
    await showWeatherForCity(city);
  } finally {
    setSearching(false);
  }
}

// Handle the search form submission without reloading the page.
async function handleSearch(event) {
  event.preventDefault();

  if (state.isLoading) {
    return;
  }

  const cityName = elements.input.value.trim();

  if (!cityName) {
    setMessage("لطفاً نام شهر را وارد کنید.", "error");
    elements.input.focus();
    return;
  }

  setSearching(true);
  clearCityOptions();
  setMessage("در حال جستجوی شهر...", "info");

  try {
    const results = await searchCities(cityName);

    if (results.length === 0) {
      setMessage("شهری با این نام پیدا نشد.", "error");
      return;
    }

    if (results.length === 1) {
      await showWeatherForCity(results[0]);
      return;
    }

    renderCityOptions(results);
    setMessage("چند شهر پیدا شد؛ شهر مورد نظر را انتخاب کنید.", "info");
  } catch (error) {
    setMessage("جستجوی شهر ممکن نشد. لطفاً اتصال اینترنت را بررسی کنید.", "error");
  } finally {
    setSearching(false);
  }
}

// Initialize the page, restore saved preferences, and attach event listeners.
function init() {
  loadUnit();
  renderRecentCities();
  elements.form.addEventListener("submit", handleSearch);
  elements.unitToggle.addEventListener("click", toggleUnit);
}

// Start the application after the HTML document is ready.
document.addEventListener("DOMContentLoaded", init);
