// ============================================
// LOADER
// ============================================
window.addEventListener('load', () => {
  const loader = document.querySelector('.loader');
  setTimeout(() => {
    loader.classList.add('hidden');
  }, 2500);
});

// ============================================
// SMART SLEEPING CUSTOM CURSOR
// ============================================
const cursorDot = document.querySelector('.cursor-dot');
const cursorOutline = document.querySelector('.cursor-outline');

if (cursorDot && cursorOutline && window.innerWidth > 768) {
  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let outlineX = window.innerWidth / 2;
  let outlineY = window.innerHeight / 2;
  let isMoving = false;
  
  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    
    // Wake up the animation loop if it was sleeping
    if (!isMoving) {
      isMoving = true;
      requestAnimationFrame(renderCursor);
    }
  });

  function renderCursor() {
    // Math to create trailing effect
    let distX = mouseX - outlineX;
    let distY = mouseY - outlineY;
    
    outlineX += distX * 0.15;
    outlineY += distY * 0.15;
    
    // Translate3d forces GPU acceleration
    cursorDot.style.transform = `translate3d(calc(${mouseX}px - 50%), calc(${mouseY}px - 50%), 0)`;
    cursorOutline.style.transform = `translate3d(calc(${outlineX}px - 50%), calc(${outlineY}px - 50%), 0)`;
    
    // If outline has practically caught up to the mouse, GO TO SLEEP
    if (Math.abs(distX) < 0.1 && Math.abs(distY) < 0.1) {
      isMoving = false;
      return; 
    }
    
    requestAnimationFrame(renderCursor);
  }

  const interactiveElements = document.querySelectorAll('a, button, .project-card, .contact-card');
  interactiveElements.forEach(el => {
    el.addEventListener('mouseenter', () => {
      cursorOutline.style.transform += ' scale(1.5)';
      cursorOutline.style.backgroundColor = 'rgba(100, 255, 218, 0.1)';
    });
    el.addEventListener('mouseleave', () => {
      cursorOutline.style.transform = cursorOutline.style.transform.replace(' scale(1.5)', '');
      cursorOutline.style.backgroundColor = 'transparent';
    });
  });
}

// ============================================
// BATCHED SCROLL HANDLER
// ============================================
const navbar = document.querySelector('.navbar');
const sections = document.querySelectorAll('section[id]');
const navLinksList = document.querySelectorAll('.nav-links a');
let isScrolling = false;

window.addEventListener('scroll', () => {
  // Throttles scroll events to stop lag spikes
  if (!isScrolling) {
    window.requestAnimationFrame(() => {
      handleScroll();
      isScrolling = false;
    });
    isScrolling = true;
  }
});

function handleScroll() {
  const scrolled = window.scrollY;

  // Navbar background 
  if (scrolled > 50) {
    navbar.classList.add('scrolled');
  } else {
    navbar.classList.remove('scrolled');
  }

  // Active Nav Link Tracker
  let current = '';
  sections.forEach(section => {
    if (scrolled >= section.offsetTop - 250) {
      current = section.getAttribute('id');
    }
  });

  navLinksList.forEach(link => {
    link.classList.remove('active');
    if (link.getAttribute('href') === `#${current}`) {
      link.classList.add('active');
    }
  });
}

// ============================================
// MOBILE NAVIGATION
// ============================================
const navToggle = document.querySelector('.nav-toggle');
const navLinks = document.querySelector('.nav-links');

if (navToggle && navLinks) {
  navToggle.addEventListener('click', () => {
    navLinks.classList.toggle('active');
    navToggle.classList.toggle('active');
  });

  document.querySelectorAll('.nav-links a').forEach(link => {
    link.addEventListener('click', () => {
      navLinks.classList.remove('active');
      navToggle.classList.remove('active');
    });
  });
}

// ============================================
// TYPING EFFECT
// ============================================
const typingText = document.querySelector('.typing-text');
if (typingText) {
  const phrases = [
    'Computer Engineering Student',
    'Full-Stack Developer',
    'Backend Specialist',
    'Problem Solver'
  ];
  let phraseIndex = 0; let charIndex = 0; let isDeleting = false; let typingSpeed = 100;

  function type() {
    const currentPhrase = phrases[phraseIndex];
    if (isDeleting) {
      typingText.textContent = currentPhrase.substring(0, charIndex - 1);
      charIndex--; typingSpeed = 50;
    } else {
      typingText.textContent = currentPhrase.substring(0, charIndex + 1);
      charIndex++; typingSpeed = 100;
    }

    if (!isDeleting && charIndex === currentPhrase.length) {
      isDeleting = true; typingSpeed = 2000;
    } else if (isDeleting && charIndex === 0) {
      isDeleting = false; phraseIndex = (phraseIndex + 1) % phrases.length; typingSpeed = 500;
    }
    setTimeout(type, typingSpeed);
  }
  type();
}

// ============================================
// HIGH PERFORMANCE INTERSECTION OBSERVERS
// ============================================
// Fade-ins
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      revealObserver.unobserve(entry.target); // Unobserve to save memory
    }
  });
}, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

document.querySelectorAll('.fade-in').forEach(el => revealObserver.observe(el));

// Stat Counters
const counterObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      const target = parseInt(entry.target.getAttribute('data-target'));
      animateCounter(entry.target, target);
      counterObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.5 });

document.querySelectorAll('.stat-number').forEach(num => counterObserver.observe(num));

function animateCounter(element, target) {
  let count = 0;
  const increment = target / 50;
  const timer = setInterval(() => {
    count += increment;
    if (count >= target) {
      element.textContent = target + '+';
      clearInterval(timer);
    } else {
      element.textContent = Math.floor(count);
    }
  }, 30);
}

// Skill Bars
const skillObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      const width = entry.target.getAttribute('data-width');
      entry.target.style.width = width + '%';
      skillObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.5 });

document.querySelectorAll('.skill-fill').forEach(fill => skillObserver.observe(fill));

// ============================================
// COPY EMAIL FUNCTION
// ============================================
function copyEmail(button) {
  const email = 'carlos.piedra@engineer.io';
  navigator.clipboard.writeText(email).then(() => {
    const originalText = button.innerHTML;
    button.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"/>
      </svg>
      <span>Copied!</span>
    `;
    setTimeout(() => { button.innerHTML = originalText; }, 2000);
  });
}

// Console Easter Egg
console.log('%c👋 Hello, Developer!', 'font-size: 20px; font-weight: bold; color: #64ffda;');
console.log('%cBuilt with ❤️ by Carlos M. Piedra', 'font-size: 14px; color: #3bbffa;');