/*import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { fleetHtml, mainHtml } from "./content";
import "./legacy.css";
import "./app.css";
import ChatbotWidget from "./components/ChatbotWidget";

const WHATSAPP = "919884743369";

function ReactPage({ html, page }) {
  const host = useRef(null);

  useEffect(() => {
    const root = host.current;
    if (!root) return;

    // Subscription plan buttons preselect the matching enquiry option.
    const handleClick = (event) => {
      const planButton = event.target.closest("[data-plan]");
      if (planButton) {
        const planSelect = root.querySelector("#plan");
        if (planSelect) {
          const name = planButton.getAttribute("data-plan").toLowerCase();
          const option = [...planSelect.options].find((item) =>
            item.text.toLowerCase().startsWith(name)
          );
          if (option) planSelect.value = option.value;
        }
      }
    };

    const openWhatsApp = (message) => {
      const url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(message)}`;
      window.open(url, "_blank", "noopener,noreferrer");
    };

    const handleSubmit = (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;

      if (form.id === "subscriptionForm") {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const success = root.querySelector("#successMessage");
        if (success) {
          success.style.display = "block";
          success.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        form.reset();
        return;
      }

      if (form.id === "qf") {
        event.preventDefault();
        const data = new FormData(form);
        const value = (key) => String(data.get(key) || "").trim();
        const message = root.querySelector("#msg");
        if (!value("n")) {
          if (message) message.textContent = "Enter your name so we know who to reply to.";
          form.elements.n.focus();
          return;
        }
        const text = [
          "Hello Daily Haulage, I would like a quote.",
          `Name: ${value("n")}`,
          `Company: ${value("c") || "-"}`,
          `Service: ${value("s")}`,
          `Route: ${value("r") || "-"}`,
          `Load and schedule: ${value("l") || "-"}`
        ].join("\n");
        if (message) message.textContent = "Opening WhatsApp…";
        openWhatsApp(text);
        return;
      }

      if (form.id === "pf") {
        event.preventDefault();
        const get = (id) => root.querySelector(`#${id}`)?.value.trim() || "";
        const error = root.querySelector("#err");
        const mobile = get("f_mob").replace(/\D/g, "").slice(-10);
        const fail = (message, id) => {
          if (error) error.textContent = message;
          root.querySelector(`#${id}`)?.focus();
        };
        if (!get("f_name")) return fail("Please enter your name.", "f_name");
        if (mobile.length !== 10) return fail("Please enter a 10-digit mobile number.", "f_mob");
        if (!get("f_vt")) return fail("Please choose your vehicle type.", "f_vt");
        if (!get("f_drv")) return fail("Please choose with driver or without driver.", "f_drv");
        if (error) error.textContent = "";
        const text = [
          "Hello Daily Haulage, I would like to attach my vehicle on monthly rental.",
          `Name: ${get("f_name")}`,
          `Mobile: ${mobile}`,
          `Vehicle type: ${get("f_vt")}`,
          `Driver option: ${get("f_drv")}`,
          `Make and model: ${get("f_make") || "-"}`,
          `Registration no.: ${get("f_reg") || "-"}`,
          `Year: ${get("f_year") || "-"}`,
          `Location: ${get("f_city") || "-"}`,
          `Expected monthly rental (₹): ${get("f_rent") || "-"}`,
          `Documents: ${get("f_docs") || "-"}`,
          `Notes: ${get("f_note") || "-"}`
        ].join("\n");
        openWhatsApp(text);
      }
    };

    root.addEventListener("click", handleClick);
    root.addEventListener("submit", handleSubmit);
    return () => {
      root.removeEventListener("click", handleClick);
      root.removeEventListener("submit", handleSubmit);
    };
  }, [page]);

  return <div ref={host} className={`legacy-page ${page}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

function App() {
  const [page, setPage] = useState(() =>
    window.location.hash === "#fleet-subscription" ? "fleet" : "main"
  );

  useEffect(() => {
    document.title = page === "fleet"
      ? "Flexible Fleet Subscription | Daily Haulage"
      : "Daily Haulage – Transport & Logistics Solutions, Coimbatore";
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);

  const switchPage = (next) => {
    setPage(next);
    window.history.replaceState(null, "", next === "fleet" ? "#fleet-subscription" : window.location.pathname);
  };

  return (
    <>
      <div className="project-switcher" role="navigation" aria-label="Website pages">
        <div className="switcher-inner">
          <span className="switcher-brand">DAILY <b>HAULAGE</b></span>
          <div className="switcher-actions">
            <button className={page === "main" ? "active" : ""} onClick={() => switchPage("main")}>
              Main Website
            </button>
            <button className={page === "fleet" ? "active" : ""} onClick={() => switchPage("fleet")}>
              Fleet Subscription
            </button>
          </div>
        </div>
      </div>
      <ReactPage key={page} page={page} html={page === "fleet" ? fleetHtml : mainHtml} />
    </>
  );
}*/
/*import React, { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { mainHtml, mainScript } from "./content";
import "./legacy.css";
import "./app.css";
import ChatbotWidget from "./components/ChatbotWidget";

function App() {
  const host = useRef(null);
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    root.innerHTML = mainHtml;
    const script = document.createElement("script");
    script.text = mainScript;
    root.appendChild(script);
    return () => {
      script.remove();
      root.innerHTML = "";
    };
  }, []);
  return <div ref={host} className="legacy-page" />;
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode><App /></React.StrictMode>
);


createRoot(document.getElementById("root")).render(
  <React.StrictMode><App /></React.StrictMode>
);
*/

import React, { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { mainHtml, mainScript } from "./content";
import "./legacy.css";
import "./app.css";
import ChatbotWidget from "./components/ChatbotWidget";

function App() {
  const host = useRef(null);

  useEffect(() => {
    const root = host.current;
    if (!root) return;

    root.innerHTML = mainHtml;

    const script = document.createElement("script");
    script.text = mainScript;
    root.appendChild(script);

    return () => {
      script.remove();
      root.innerHTML = "";
    };
  }, []);

  return (
    <>
      <div ref={host} />
      <ChatbotWidget />
    </>
  );
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
