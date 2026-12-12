"""
Comprehensive Job Position Library for ASHVANCE TECH – Smart Interview AI (Module 5).
Provides 60+ positions across 6 categories, with autocomplete search,
role-specific evaluation weights, and syllabus metadata.
"""

from typing import Any, Dict, List

DEFAULT_CODING_WEIGHTS = {
    "technical_knowledge": 0.25,
    "practical_implementation": 0.20,
    "problem_solving": 0.15,
    "communication_skills": 0.15,
    "project_understanding": 0.10,
    "coding_logical_thinking": 0.10,
    "behavioral_responses": 0.05,
}

DEFAULT_NON_CODING_WEIGHTS = {
    "technical_knowledge": 0.25,
    "practical_implementation": 0.25,
    "problem_solving": 0.15,
    "communication_skills": 0.20,
    "project_understanding": 0.10,
    "coding_logical_thinking": 0.00,
    "behavioral_responses": 0.05,
}


def _slugify(title: str) -> str:
    return (
        title.lower()
        .replace("/", "-")
        .replace(".", "dot")
        .replace("++", "pp")
        .replace(" ", "-")
    )


_RAW_POSITIONS: List[tuple[str, str, bool, List[str]]] = [
    # Software Development
    ("Software Engineer", "Software Development", True, ["Data Structures & Algorithms", "System Design", "OOP & Design Patterns", "Databases & SQL", "APIs & Testing"]),
    ("Software Developer", "Software Development", True, ["Core Programming", "Algorithms", "Clean Code", "Git & CI/CD", "Debugging"]),
    ("Python Developer", "Software Development", True, ["Python Internals", "OOP & Decorators", "Generators & Asyncio", "FastAPI / Django / Flask", "SQL & ORM"]),
    ("Java Developer", "Software Development", True, ["Core Java & JVM", "Collections & Streams", "Multithreading", "Spring Boot", "Hibernate & SQL"]),
    ("C++ Developer", "Software Development", True, ["Memory Management & Pointers", "STL", "Concurrency", "Templates", "Performance Optimization"]),
    ("JavaScript Developer", "Software Development", True, ["Event Loop & Async", "Closures & Prototypes", "ES6+", "DOM & Browser APIs", "Testing"]),
    ("Frontend Developer", "Software Development", True, ["HTML5 & Semantic CSS", "JavaScript / TypeScript", "React / Next.js", "State Management", "Web Performance & Accessibility"]),
    ("Backend Developer", "Software Development", True, ["REST & GraphQL APIs", "Databases & Indexing", "Caching & Queues", "Authentication & Security", "Microservices"]),
    ("Full Stack Developer", "Software Development", True, ["Frontend Architecture", "Backend APIs", "Database Design", "Auth & Security", "Cloud Deployment"]),
    ("React Developer", "Software Development", True, ["React Hooks & Lifecycle", "Rendering & Reconciliation", "State & Data Fetching", "TypeScript", "Testing"]),
    ("Angular Developer", "Software Development", True, ["Modules & Standalone Components", "RxJS & Observables", "Change Detection", "Forms & Routing", "Testing"]),
    ("Node.js Developer", "Software Development", True, ["Event Loop & Streams", "Express / Fastify / NestJS", "MongoDB & PostgreSQL", "Auth & Rate Limiting", "Clustering"]),
    ("PHP Developer", "Software Development", True, ["Modern PHP 8+", "Laravel / Symfony", "MySQL Optimization", "REST APIs", "Security"]),
    (".NET Developer", "Software Development", True, ["C# & .NET Core", "ASP.NET Web API", "Entity Framework", "Async/Await", "SQL Server"]),
    ("Mobile Application Developer", "Software Development", True, ["Mobile Architecture", "Offline Storage", "Networking & Caching", "UI Performance", "App Lifecycle"]),
    ("Android Developer", "Software Development", True, ["Kotlin & Coroutines", "Jetpack Compose", "MVVM & Clean Architecture", "Room & Retrofit", "Performance"]),
    ("iOS Developer", "Software Development", True, ["Swift & Concurrency", "SwiftUI & UIKit", "ARC & Memory", "CoreData & Networking", "App Store Guidelines"]),
    # Artificial Intelligence and Data
    ("AI Engineer", "Artificial Intelligence and Data", True, ["LLM Architectures", "RAG & Vector Databases", "Prompt & Agent Engineering", "Model Evaluation", "Deployment & Latency"]),
    ("Machine Learning Engineer", "Artificial Intelligence and Data", True, ["Supervised & Unsupervised ML", "Feature Engineering", "Model Evaluation & Tuning", "Deep Learning", "MLOps & Serving"]),
    ("Deep Learning Engineer", "Artificial Intelligence and Data", True, ["Neural Networks & Backprop", "CNN & Vision", "Transformers & Attention", "PyTorch / TensorFlow", "GPU Optimization"]),
    ("Generative AI Engineer", "Artificial Intelligence and Data", True, ["Foundation Models", "Fine-Tuning & LoRA", "RAG Pipelines", "Guardrails & Evals", "Multimodal AI"]),
    ("LLM Engineer", "Artificial Intelligence and Data", True, ["Tokenization & Context", "Inference Optimization", "Tool Calling & Agents", "RAG & Retrieval", "Evaluation Benchmarks"]),
    ("Prompt Engineer", "Artificial Intelligence and Data", False, ["Structured Prompting", "Few-Shot & Chain-of-Thought", "Output Schemas", "Red-Teaming & Safety", "Eval Suites"]),
    ("NLP Engineer", "Artificial Intelligence and Data", True, ["Text Preprocessing", "Embeddings & Transformers", "NER & Classification", "Sequence Modeling", "LLM Evaluation"]),
    ("Computer Vision Engineer", "Artificial Intelligence and Data", True, ["OpenCV & Image Processing", "Object Detection (YOLO)", "Segmentation", "Model Quantization", "Real-Time Inference"]),
    ("Data Scientist", "Artificial Intelligence and Data", True, ["Probability & Statistics", "Python / Pandas / NumPy", "Predictive Modeling", "A/B Testing", "Data Storytelling"]),
    ("Data Analyst", "Artificial Intelligence and Data", True, ["SQL & Window Functions", "Excel & Python", "KPI Design", "Dashboards & BI", "Business Insights"]),
    ("Data Engineer", "Artificial Intelligence and Data", True, ["ETL / ELT Pipelines", "Apache Spark", "Data Warehousing", "Airflow & Orchestration", "Data Modeling"]),
    ("Business Intelligence Analyst", "Artificial Intelligence and Data", True, ["Dimensional Modeling", "SQL Reporting", "Power BI / Tableau", "DAX & Measures", "Stakeholder Reporting"]),
    ("Power BI Developer", "Artificial Intelligence and Data", False, ["Power Query & M", "DAX Modeling", "Star Schema", "Row-Level Security", "Performance Tuning"]),
    # Cloud and Infrastructure
    ("DevOps Engineer", "Cloud and Infrastructure", True, ["Linux & Networking", "Docker & Containers", "CI/CD Pipelines", "Terraform / IaC", "Monitoring & Logging"]),
    ("Cloud Engineer", "Cloud and Infrastructure", True, ["IAM & Cloud Security", "Compute & Serverless", "VPC & Networking", "Storage & Databases", "Cost Optimization"]),
    ("AWS Engineer", "Cloud and Infrastructure", True, ["EC2, ECS & EKS", "Lambda & API Gateway", "S3, RDS & DynamoDB", "IAM & KMS", "CloudFormation / Terraform"]),
    ("Azure Engineer", "Cloud and Infrastructure", True, ["Azure AD / Entra ID", "AKS & App Service", "Azure SQL & Cosmos DB", "ARM / Bicep", "Azure DevOps"]),
    ("GCP Engineer", "Cloud and Infrastructure", True, ["GKE & Cloud Run", "BigQuery & Pub/Sub", "Cloud SQL & GCS", "IAM & VPC", "Terraform on GCP"]),
    ("Site Reliability Engineer", "Cloud and Infrastructure", True, ["SLIs, SLOs & Error Budgets", "Incident Response", "Observability", "Distributed Systems", "Automation"]),
    ("Kubernetes Engineer", "Cloud and Infrastructure", True, ["Pods, Deployments & Services", "Ingress & CNI", "Helm & Operators", "RBAC & Security", "Cluster Troubleshooting"]),
    ("MLOps Engineer", "Cloud and Infrastructure", True, ["Model Registry & Versioning", "Feature Stores", "CI/CD for ML", "Docker & KServe", "Drift Monitoring"]),
    ("Cybersecurity Analyst", "Cloud and Infrastructure", False, ["SIEM & Threat Detection", "Incident Response", "Vulnerability Assessment", "Network Security", "OWASP Top 10"]),
    ("Security Engineer", "Cloud and Infrastructure", True, ["Application Security", "Auth & Cryptography", "Cloud Security Posture", "Threat Modeling", "Penetration Testing"]),
    ("Network Engineer", "Cloud and Infrastructure", False, ["TCP/IP & OSI Model", "Routing & Switching", "DNS, DHCP & BGP", "Firewalls & VPNs", "Packet Analysis"]),
    # Design and Product
    ("UI Designer", "Design and Product", False, ["Visual Hierarchy", "Design Systems", "Typography & Color", "Figma Components", "Responsive Grids"]),
    ("UX Designer", "Design and Product", False, ["User Flows & Wireframes", "Information Architecture", "Usability Testing", "Accessibility (WCAG)", "Design Thinking"]),
    ("UI/UX Designer", "Design and Product", False, ["End-to-End Product Design", "Prototyping in Figma", "Design Systems", "User Research", "Handoff to Engineering"]),
    ("UI/UX Analyst", "Design and Product", False, ["Heuristic Evaluation", "Funnel & Heatmap Analysis", "Usability Audits", "A/B Test Insights", "Accessibility"]),
    ("Product Designer", "Design and Product", False, ["Product Strategy", "Problem Framing", "Interaction Design", "Design Systems", "Metrics & Iteration"]),
    ("UX Researcher", "Design and Product", False, ["Qualitative Interviews", "Usability Study Design", "Survey Methodology", "Synthesis & Personas", "Stakeholder Readouts"]),
    ("Business Analyst", "Design and Product", False, ["Requirements Gathering", "BRD / PRD & User Stories", "Process Modeling (BPMN)", "SQL & Data Analysis", "Stakeholder Management"]),
    ("Product Analyst", "Design and Product", True, ["Product Metrics & Funnels", "SQL & Cohort Analysis", "Experimentation & A/B Tests", "Retention Analysis", "Dashboards"]),
    ("Product Manager", "Design and Product", False, ["Product Vision & Roadmaps", "Prioritization Frameworks", "Metrics & North Star", "Go-to-Market", "Cross-Functional Leadership"]),
    ("Project Manager", "Design and Product", False, ["Agile & Scrum", "Risk & Dependency Management", "Resource Planning", "Stakeholder Communication", "Delivery Tracking"]),
    ("QA Engineer", "Design and Product", True, ["Test Strategy & Plans", "API Testing", "Automation Frameworks", "Bug Triage", "CI Integration"]),
    ("Automation Test Engineer", "Design and Product", True, ["Playwright / Selenium / Cypress", "Page Object Model", "API Test Automation", "CI/CD Execution", "Flaky Test Handling"]),
    ("Manual Testing Engineer", "Design and Product", False, ["Test Case Design", "Exploratory & Regression Testing", "Bug Lifecycle", "Mobile & Cross-Browser QA", "SQL Verification"]),
    # Other Professional Roles
    ("HR Executive", "Other Professional Roles", False, ["Talent Acquisition", "Employee Relations", "Onboarding & Retention", "HR Policies & Compliance", "HRIS & Metrics"]),
    ("Technical Recruiter", "Other Professional Roles", False, ["Boolean & Sourcing", "Role Calibration", "Candidate Screening", "Pipeline Management", "Offer Negotiation"]),
    ("Digital Marketing Executive", "Other Professional Roles", False, ["Performance Marketing", "Campaign Analytics", "Content & Social Strategy", "Conversion Optimization", "Attribution"]),
    ("SEO Specialist", "Other Professional Roles", False, ["Technical SEO", "On-Page & Schema Markup", "Keyword Research", "Core Web Vitals", "Search Console & Analytics"]),
    ("Content Writer", "Other Professional Roles", False, ["Editorial Strategy", "SEO Copywriting", "Technical & SaaS Writing", "Tone & Brand Voice", "Content Audits"]),
    ("Financial Analyst", "Other Professional Roles", False, ["Financial Modeling", "Valuation & Forecasting", "P&L / Cash Flow Analysis", "Excel & SQL", "Variance Reporting"]),
    ("Operations Analyst", "Other Professional Roles", False, ["Process Optimization", "KPI & SLA Tracking", "SQL / Excel", "Root-Cause Analysis", "Capacity Planning"]),
    ("Customer Success Executive", "Other Professional Roles", False, ["Onboarding & Adoption", "QBRs & Renewals", "Churn Prevention", "Upsell Strategy", "Stakeholder Empathy"]),
    ("Technical Support Engineer", "Other Professional Roles", False, ["Troubleshooting & Logs", "API & HTTP Debugging", "SQL Queries", "SLA Management", "Customer Communication"]),
    ("Technical Consultant", "Other Professional Roles", False, ["Solution Architecture", "Client Discovery", "Integration Design", "Technical Demos", "Delivery Governance"]),
]


def get_builtin_positions() -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    for title, category, is_coding, syllabus in _RAW_POSITIONS:
        items.append(
            {
                "slug": _slugify(title),
                "title": title,
                "category": category,
                "is_coding_role": is_coding,
                "syllabus": syllabus,
                "evaluation_weights": DEFAULT_CODING_WEIGHTS if is_coding else DEFAULT_NON_CODING_WEIGHTS,
                "description": f"AI-powered interview assessment and preparation track for {title} ({category}).",
            }
        )
    return items


def find_position_by_title_or_slug(query: str) -> Dict[str, Any]:
    q = (query or "").strip().lower()
    positions = get_builtin_positions()
    for p in positions:
        if p["slug"] == q or p["title"].lower() == q:
            return p
    for p in positions:
        if q and (q in p["title"].lower() or q in p["slug"]):
            return p
    return positions[0]
