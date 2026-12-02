# Pacotes de elenco

Cada subpasta é um pacote (`data/cast/<pacote>/*.json`) que substitui personagens gerados por figuras definidas em dados. Regras (SPEC §27):

- Só dados públicos (cargo, idade, ideologia declarada, traços notórios).
- Nome **inspirado** por padrão; nome real só com `nameMode: 'real'`.
- Traços ocultos (ex.: corruptível) são sorteados a cada partida — o validador recusa traços com `hiddenChance ≥ 0,5` em `publicTraits`.
- Nenhum crime roteirizado.

O pacote `real-names` entra no M17.
