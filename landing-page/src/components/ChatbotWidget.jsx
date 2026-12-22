import React, { useState } from "react";
import "./ChatbotWidget.css";

const CHATBOT_EMBED_URL = import.meta.env.VITE_CHATBOT_EMBED_URL || (
  import.meta.env.DEV
    ? "http://localhost:3000/embed.html"
    : "https://daily-haulage-ai-assistant.onrender.com/embed.html"
);
const WELCOME_MESSAGE = "Hello! Welcome to Daily Haulage. How can I help you today?";

export default function ChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);

  const handleOpen = () => {
    setIsOpen(true);
    setIsMinimized(false);
  };

  const handleMinimize = () => {
    setIsMinimized((prev) => !prev);
  };

  const handleClose = () => {
    setIsOpen(false);
    setIsMinimized(false);
  };

  return (
    <div className="dh-chat-root" aria-live="polite">
      {!isOpen ? (
        <button
          type="button"
          className="dh-chat-launcher"
          onClick={handleOpen}
          aria-label="Open Daily Haulage AI Assistant"
        >
          <span className="dh-chat-launcher-dot" aria-hidden="true" />
          <span>Chat with Daily Haulage AI</span>
        </button>
      ) : (
        <section
          className={`dh-chat-window${isMinimized ? " is-minimized" : ""}`}
          aria-label="Daily Haulage AI Assistant"
        >
          <header className="dh-chat-header">
            <div className="dh-chat-brand">
              <span className="dh-chat-title">Daily Haulage AI Assistant</span>
              <span className="dh-chat-subtitle">Transport &amp; Fleet Support</span>
            </div>
            <div className="dh-chat-controls">
              <button
                type="button"
                className="dh-chat-ctrl-btn"
                onClick={handleMinimize}
                aria-label={isMinimized ? "Expand chat" : "Minimize chat"}
                title={isMinimized ? "Expand" : "Minimize"}
              >
                {isMinimized ? "+" : "−"}
              </button>
              <button
                type="button"
                className="dh-chat-ctrl-btn"
                onClick={handleClose}
                aria-label="Close chat"
                title="Close"
              >
                ×
              </button>
            </div>
          </header>

          {!isMinimized && (
            <>
              <div className="dh-chat-welcome">{WELCOME_MESSAGE}</div>
              <div className="dh-chat-body">
                <iframe
                  src={CHATBOT_EMBED_URL}
                  title="Daily Haulage AI Assistant"
                  className="dh-chat-iframe"
                  allow="microphone"
                />
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
