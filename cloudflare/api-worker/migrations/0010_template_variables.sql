-- Which value fills each WhatsApp template variable ({{1}}, {{2}}, ...), as JSON.
-- NULL keeps the original behaviour: {{1}} = first name, {{2}} = audio link.
ALTER TABLE SchedulePlans ADD COLUMN TemplateVariables TEXT NULL;
